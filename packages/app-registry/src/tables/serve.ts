import type { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { notFound } from '../http/problem.ts';
import { publicRead } from '../http/public-read.ts';
import { frameFor, publicFrame } from '../pages/page-kit.ts';
import { pageHeaders, renderPage } from '../pages/layout.ts';
import { tableMeta, tablePublicBody } from '../pages/table-pages.ts';
import { serviceOrigins } from '@be-music/service-web-theme';
import { servedEntries, type StoredTableEntry, type TableMetadata } from './format.ts';
import { listedReleases, loadServedTable } from './tables.ts';

/** A table is the same for everyone, and a minute-old copy is fine (section 3.7). */
const PUBLIC_HEADERS = {
  'cache-control': 'public, max-age=60',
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

/** What a published table's page shows: the table, its level order and the entries served now. */
export async function servedTablePage(c: AppContext, slug: string) {
  const { table, headerKey, dataKey } = await loadServedTable(c, slug);
  const [header, entries] = await Promise.all([
    readJSON<{ level_order?: TableMetadata['levelOrder'] }>(c, headerKey),
    servedData(c, dataKey),
  ]);
  return { table, levelOrder: header.level_order ?? [], entries };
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
  publicRead(app, '/tables/:slug{[a-z0-9-]+}', (c) => c.redirect(`/tables/${c.req.param('slug')}/`, 301));

  publicRead(app, '/tables/:slug{[a-z0-9-]+}/', async (c) => {
    const { table, levelOrder, entries } = await servedTablePage(c, c.req.param('slug'));
    // The same page for everyone, so a shared cache may keep it: no account in its header.
    const plain = await frameFor(c, null, { bmstable: 'header.json' });
    // The table's page for readers, `/difficulty-tables/{slug}`, is the one search engines list.
    const frame = publicFrame(c, plain, tableMeta(plain.locale, { table, entries }, false));
    const body = renderPage(
      frame,
      table.name,
      tablePublicBody(frame.locale, {
        table,
        levelOrder,
        entries,
        addURL: new URL(`/library/add?type=table&id=${table.id}`, serviceOrigins(new URL(c.req.url).hostname).play)
          .href,
      }),
    );
    return c.body(body, 200, {
      ...PUBLIC_HEADERS,
      'content-type': 'text/html; charset=utf-8',
      vary: 'accept-language',
      'content-security-policy': pageHeaders(c.req.url)['content-security-policy']!,
    });
  });

  publicRead(app, '/tables/:slug{[a-z0-9-]+}/header.json', async (c) => {
    const { headerKey } = await loadServedTable(c, c.req.param('slug'));
    return json(await readJSON(c, headerKey));
  });

  publicRead(app, '/tables/:slug{[a-z0-9-]+}/data.json', async (c) => {
    const { dataKey } = await loadServedTable(c, c.req.param('slug'));
    return json(await servedData(c, dataKey));
  });
}
