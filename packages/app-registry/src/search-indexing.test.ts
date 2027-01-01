import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

const REGISTRY = 'https://registry.test';
const CONTENT = 'https://content.test';
let env: Env;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const request = async (url: string, environment: string | undefined, init?: RequestInit) =>
  createApp().request(url, init, {
    ...env,
    SHOW_COURSES_AND_TABLES: 'true',
    PUBLIC_ORIGIN: REGISTRY,
    USER_CONTENT_ORIGIN: CONTENT,
    REGISTRY_ENVIRONMENT: environment,
  });

describe('X-Robots-Tag', () => {
  test.each([
    ['a page', `${REGISTRY}/difficulty-tables`, 200],
    ['a catalog preflight', `${REGISTRY}/bemuse/index.json`, 204, { method: 'OPTIONS' }],
    ['a redirect', `${REGISTRY}/tables/some-table`, 301],
    ['a missing table', `${REGISTRY}/tables/missing/header.json`, 404],
    ['the content host', `${CONTENT}/missing`, 404],
  ] as const)('keeps %s of the preview out of search engines, and only there', async (_name, url, status, init?) => {
    const preview = await request(url, 'preview', init);
    expect(preview.status).toBe(status);
    expect(preview.headers.get('x-robots-tag')).toBe('noindex');
    for (const environment of ['production', undefined]) {
      expect((await request(url, environment, init)).headers.has('x-robots-tag')).toBe(false);
    }
  });
});

describe('the pages of the Registry', () => {
  const origin = 'http://localhost';
  const as = 'index-ann';
  let registry: ReturnType<typeof createTestRegistry>;
  let steps: ReturnType<typeof draftSteps>;
  let trackPath = '';
  const json = async (response: Response) => (await response.json()) as Record<string, any>;
  const head = async (path: string, account?: string) =>
    (await (await registry.request(path, account === undefined ? {} : { as: account })).text()).split('</head>')[0]!;
  const ogURL = (page: string) => /og:url" content="([^"]+)"/.exec(page)?.[1];

  beforeAll(async () => {
    registry = createTestRegistry({ ...env, SHOW_COURSES_AND_TABLES: 'true' });
    steps = draftSteps(registry);
    const draft = await steps.readyDraft(as, {
      rights: WEB_ONLY,
      config: { track: { title: 'Indexed', artist: 'Ann & Bea', genre: 'TRANCE' } },
    });
    const release = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as,
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect(release.status).toBe(201);
    await registry.runBackground();
    const [track] = (await json(await registry.request('/v0/tracks'))).items;
    trackPath = `/artists/${as}/tracks/${track.id}`;
  }, 60_000);

  async function publishPackage(slug: string, visibility: 'public' | 'unlisted') {
    const created = await json(
      await registry.request('/v0/packages', {
        method: 'POST',
        as,
        key: steps.key(),
        json: { ownerPublisherId: await registry.artistOf(as), slug, title: slug, visibility },
      }),
    );
    await env.DB.prepare(
      `insert into package_editions (id, package_id, revision, title, digest, published_by_account_sub, published_at)
       values (?, ?, 1, 't', 'd', ?, 1)`,
    )
      .bind(`${slug}-edition`, created.id, as)
      .run();
    await env.DB.prepare(`update packages set state = 'published', current_edition_id = ? where id = ?`)
      .bind(`${slug}-edition`, created.id)
      .run();
  }

  test.each([
    '/',
    '/tracks',
    '/packages',
    '/artists',
    '/courses',
    '/difficulty-tables',
    '/terms',
    '/guide',
    `/artists/${as}`,
  ])('%s is for search engines, at its own URL', async (path) => {
    const page = await head(path);
    expect(page).not.toContain('noindex');
    expect(ogURL(page)).toBe(new URL(path, origin).href);
  });

  test('a track says who made it and what it is', async () => {
    const page = await head(trackPath);
    expect(page).not.toContain('noindex');
    expect(ogURL(page)).toBe(origin + trackPath);
    expect(page).toContain('og:title" content="Indexed · Be-Music Registry"');
    expect(page).toContain('og:description" content="Ann &amp; Bea · TRANCE');
  });

  test('searches, later pages, Studio and problems stay out', async () => {
    for (const path of ['/tracks?q=x', '/artists?cursor=01900000-0000-7000-8000-000000000001', '/search', '/missing']) {
      expect(await head(path), path).toContain('noindex');
    }
    for (const path of ['/studio', '/settings']) expect(await head(path, as), path).toContain('noindex');
  });

  test('an Artist that publishes nothing stays out', async () => {
    await registry.artistOf('index-idle');
    expect(await head('/artists/index-idle')).toContain('noindex');
  });

  test('an unlisted Package is previewed where its link is shared, and stays out', async () => {
    await publishPackage('index-open', 'public');
    await publishPackage('index-link', 'unlisted');
    expect(await head('/packages/index-open')).not.toContain('noindex');
    const unlisted = await head('/packages/index-link');
    expect(unlisted).toContain('noindex');
    expect(ogURL(unlisted)).toBe(`${origin}/packages/index-link`);
  });

  test('serves the picture of its link previews', async () => {
    const path = new URL(/og:image" content="([^"]+)"/.exec(await head('/'))![1]!).pathname;
    const picture = await registry.request(path);
    expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/png']);
    const header = new DataView(await picture.arrayBuffer());
    expect([header.getUint32(16), header.getUint32(20)]).toEqual([1200, 630]);
  });
});
