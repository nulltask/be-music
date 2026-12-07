import type { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { notFound } from '../http/problem.ts';
import { frameFor } from '../pages/page-kit.ts';
import { pageCSP, renderPage } from '../pages/layout.ts';
import { tablePublicBody } from '../pages/table-pages.ts';
import { serviceOrigins } from '@be-music/service-web-theme';
import { servedEntries, type StoredTableEntry, type TableMetadata } from './format.ts';
import { listedReleases, loadServedTable } from './tables.ts';

/** Anyone may read a table, from any origin, and a minute-old copy is fine (section 3.7). */
const PUBLIC_HEADERS = {
  'cache-control': 'public, max-age=60',
  'access-control-allow-origin': '*',
  'x-content-type-options': 'nosniff',
};

async function readJSON<T>(c: AppContext, key: string): Promise<T> {
  const object = await c.env.ARTIFACTS?.get(key);
  if (object === null || object === undefined) throw notFound('The difficulty table');
  return (await object.json()) as T;
}

/** A revision's `data.json` as served now: without entries whose Release is no longer listed. */
export async function servedData(c: AppContext, dataKey: string) {
  const stored = await readJSON<StoredTableEntry[]>(c, dataKey);
  const listed = await listedReleases(
    c,
    stored.flatMap((entry) => (entry.releaseId === undefined ? [] : [entry.releaseId])),
  );
  return servedEntries(stored, listed);
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { ...PUBLIC_HEADERS, 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * A published table at its URL (section 3.7): the page with `<meta name="bmstable" content="header.json">`, the
 * header, and the data its `data_url` names, all relative to `/tables/{slug}/`. A taken-down table answers 404.
 */
export function mountTableDelivery(app: Hono<AppEnv>): void {
  app.get('/tables/:slug{[a-z0-9-]+}', (c) => c.redirect(`/tables/${c.req.param('slug')}/`, 301));

  app.get('/tables/:slug{[a-z0-9-]+}/', async (c) => {
    const { table, headerKey, dataKey } = await loadServedTable(c, c.req.param('slug'));
    const [header, entries] = await Promise.all([
      readJSON<{ level_order?: TableMetadata['levelOrder'] }>(c, headerKey),
      servedData(c, dataKey),
    ]);
    // The same page for everyone, so a shared cache may keep it: no account in its header.
    const frame = await frameFor(c, null, { bmstable: 'header.json' });
    const body = renderPage(
      frame,
      table.name,
      tablePublicBody(frame.locale, {
        table,
        levelOrder: header.level_order ?? [],
        entries,
        followURL: new URL(`/library/add?type=table&id=${table.id}`, serviceOrigins(new URL(c.req.url).hostname).play)
          .href,
      }),
    );
    return c.body(body, 200, {
      ...PUBLIC_HEADERS,
      'content-type': 'text/html; charset=utf-8',
      vary: 'accept-language',
      'content-security-policy': pageCSP(new URL(serviceOrigins(new URL(c.req.url).hostname).play).origin),
    });
  });

  app.get('/tables/:slug{[a-z0-9-]+}/header.json', async (c) => {
    const { headerKey } = await loadServedTable(c, c.req.param('slug'));
    return json(await readJSON(c, headerKey));
  });

  app.get('/tables/:slug{[a-z0-9-]+}/data.json', async (c) => {
    const { dataKey } = await loadServedTable(c, c.req.param('slug'));
    return json(await servedData(c, dataKey));
  });
}
