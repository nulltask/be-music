import { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { etagMatches, PUBLIC_MAX_AGE_SECONDS } from '../releases/delivery.ts';
import {
  CATALOG_PAGE_SIZE,
  catalogSnapshotKey,
  currentCatalog,
  type CatalogContext,
  type CatalogTarget,
  type NativeSnapshot,
} from './build.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const contextOf = (c: AppContext): CatalogContext => ({ env: c.env, now: c.get('deps').now });

/** Headers of a public catalog: any page may read it, and it is cached only briefly so takedowns show soon. */
const catalogHeaders = (etag: string) => ({
  'content-type': 'application/json; charset=utf-8',
  etag,
  'cache-control': `public, max-age=${PUBLIC_MAX_AGE_SECONDS}`,
  'access-control-allow-origin': '*',
  'x-content-type-options': 'nosniff',
});

/** A cursor of a native catalog: the generation it pages through and the offset of the next entry. */
export function parseCatalogCursor(cursor: string | undefined): { generation: number; offset: number } | undefined {
  if (cursor === undefined) return undefined;
  const match = /^(\d{1,9})\.(\d{1,7})$/.exec(cursor);
  if (match === null) throw new Problem(400, 'invalid-request', 'The cursor is invalid.');
  return { generation: Number(match[1]), offset: Number(match[2]) };
}

const notFound = () => new Problem(404, 'not-found', 'No such catalog.');

/**
 * A page of a native catalog (docs/registry-spec.md section 3.6). Every page of one walk comes from the same
 * generation's snapshot: a cursor names it, and once that snapshot is gone the walk must start again (409).
 */
async function serveNativeCatalog(c: AppContext, target: CatalogTarget): Promise<Response> {
  const cursor = parseCatalogCursor(c.req.query('cursor'));
  const current = await currentCatalog(contextOf(c), target);
  if (current === undefined) throw notFound();
  const generation = cursor?.generation ?? current.generation;
  const key = generation === current.generation ? current.key : catalogSnapshotKey(target, generation);
  const object = await c.env.ARTIFACTS?.get(key);
  if (object === null || object === undefined) {
    if (cursor === undefined) throw notFound();
    throw new Problem(409, 'catalog-changed', 'The catalog changed; start again from the first page.');
  }
  const offset = cursor?.offset ?? 0;
  const etag = `"${target.kind}-${generation}-${offset}"`;
  if (etagMatches(c.req.header('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: catalogHeaders(etag) });
  }
  const snapshot = (await object.json()) as NativeSnapshot;
  // Summaries vary in size. Keep pages below the document limit used by external clients.
  const { entries, ...info } = snapshot;
  const encoder = new TextEncoder();
  const pageEntries: string[] = [];
  const metadata = JSON.stringify(info).slice(0, -1);
  let size = encoder.encode(metadata).byteLength;
  let end = offset;
  while (end < entries.length && end - offset < CATALOG_PAGE_SIZE) {
    const entry = JSON.stringify(entries[end]);
    size += encoder.encode(entry).byteLength + 1;
    if (pageEntries.length > 0 && size > 3 * 1024 * 1024) break;
    pageEntries.push(entry);
    end += 1;
  }
  const next = end < entries.length ? `,"nextCursor":"${generation}.${end}"` : '';
  return new Response(`${metadata},"entries":[${pageEntries.join(',')}]${next}}`, { headers: catalogHeaders(etag) });
}

/** A Bemuse music server index (section 6.2): one document, rebuilt when what it lists changes. */
async function serveBemuseCatalog(c: AppContext, target: CatalogTarget): Promise<Response> {
  const current = await currentCatalog(contextOf(c), target);
  const object = current === undefined ? null : await c.env.ARTIFACTS?.get(current.key);
  if (current === undefined || object === null || object === undefined) throw notFound();
  const etag = `"${target.kind}-${current.generation}"`;
  if (etagMatches(c.req.header('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: catalogHeaders(etag) });
  }
  return new Response(object.body, { headers: catalogHeaders(etag) });
}

const NATIVE_TYPES = new Set(['artist', 'team', 'compilation', 'track']);

/** `/v0/catalogs/:type/:id`: the native subscription catalogs. */
export function mountCatalogRoutes(v0: Hono<AppEnv>): void {
  v0.get('/catalogs/:type/:id', (c) => {
    const type = c.req.param('type');
    const id = c.req.param('id');
    if (!NATIVE_TYPES.has(type) || !UUID.test(id)) throw notFound();
    return serveNativeCatalog(c, { kind: type as CatalogTarget['kind'], id });
  });
}

/** `/bemuse/…`: the Bemuse catalogs of every compatible Release, and per Artist, Team and Compilation. */
export function createBemuseCatalogRoutes() {
  const bemuse = new Hono<AppEnv>();
  bemuse.get('/bemuse/index.json', (c) => serveBemuseCatalog(c, { kind: 'bemuse', id: '' }));
  for (const kind of ['artist', 'team', 'compilation'] as const) {
    bemuse.get(`/bemuse/${kind}s/:id/index.json`, (c) => {
      const id = c.req.param('id');
      if (!UUID.test(id)) throw notFound();
      return serveBemuseCatalog(c, { kind: `bemuse-${kind}`, id });
    });
  }
  bemuse.options('/bemuse/*', (c) =>
    c.body(null, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD',
      'access-control-allow-headers': 'if-none-match',
      'access-control-max-age': '86400',
    }),
  );
  return bemuse;
}
