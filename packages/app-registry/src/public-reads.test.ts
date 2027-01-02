import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

const ORIGIN = 'https://client.example';
const ID = '01900000-0000-7000-8000-000000000001';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, SHOW_COURSES_AND_TABLES: 'true' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const allowed = (response: Response) => response.headers.get('access-control-allow-origin');
/** Reads `path` as a page of another origin does: without a session. */
const readElsewhere = (path: string, from = registry) => from.request(path, { headers: { origin: ORIGIN } });

/** Every GET route of the API, the files and the difficulty tables, with a path it matches. The rest are pages. */
const READS = [...new Set(createApp().routes.flatMap(({ method, path }) => (method === 'GET' ? [path] : [])))]
  .filter((path) => /^\/(?:v0|releases|preview|bemuse|schemas)\/|^\/tables\/:slug/.test(path))
  .map((route) => ({
    route,
    path: route
      .replace(/:slug(?:\{[^}]*\})?/, 'none')
      .replace(':sha256', 'a'.repeat(64))
      .replace(':revision', '1')
      .replace(':type', 'track')
      .replace(':file', '0.0.0.json')
      .replace(/:\w+/g, ID)
      .replace('*', 'bemuse-song.json'),
  }));

describe('a read from another origin', () => {
  // A new route that answers a visitor fails here until `publicRead` declares it.
  test.each(READS)('$route: a visitor may read the answer and the refusal, or has to sign in', async ({ path }) => {
    const answer = await readElsewhere(path);
    const preflight = await registry.request(path, {
      method: 'OPTIONS',
      headers: { origin: ORIGIN, 'access-control-request-method': 'GET', 'access-control-request-headers': 'range' },
    });
    // The moderators' routes answer as ones that do not exist, which no other origin can read either.
    if (path.startsWith('/v0/admin/')) {
      const missing = await readElsewhere('/v0/admin/nope');
      expect([answer.status, allowed(answer), allowed(preflight)]).toEqual([missing.status, allowed(missing), null]);
      return;
    }
    if (answer.status === 401) {
      expect([allowed(answer), allowed(preflight)]).toEqual([null, null]);
      return;
    }
    expect(allowed(answer)).toBe('*');
    expect(answer.headers.get('access-control-expose-headers')).toContain('retry-after');
    expect([preflight.status, allowed(preflight)]).toEqual([204, '*']);
    expect(preflight.headers.get('access-control-allow-headers')).toBe('if-none-match, range');
    expect(answer.headers.get('access-control-allow-credentials')).toBeNull();
  });

  test('is told that it asked too often', async () => {
    const limiter = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    const limited = createTestRegistry({ ...env, SEARCH_LIMITER: limiter });
    for (const path of ['/v0/tracks', '/v0/packages', '/v0/courses', '/v0/tables', '/v0/charts/resolve']) {
      const response = await readElsewhere(path, limited);
      expect([response.status, response.headers.get('retry-after'), allowed(response)], path).toEqual([429, '60', '*']);
    }
  });

  test('is told that a list of Discover changed', async () => {
    for (const path of ['/v0/discover/new', '/v0/discover/packages']) {
      const response = await readElsewhere(`${path}?snapshotId=stale`);
      expect((await json(response)).code, path).toBe('catalog-changed');
      expect(allowed(response), path).toBe('*');
    }
  });

  test('is told when something fails', async () => {
    const broken = createTestRegistry({ ...env, ARTIFACTS: { get: () => Promise.reject(new Error('down')) } } as never);
    const response = await readElsewhere('/bemuse/index.json', broken);
    expect([response.status, allowed(response)]).toEqual([500, '*']);
  });

  test('is told by the host of the files that one was taken down', async () => {
    const draft = await steps.readyDraft('reads-ann', { rights: WEB_ONLY });
    const release = await json(
      await registry.request(`/v0/drafts/${draft.id}/publish`, {
        method: 'POST',
        as: 'reads-ann',
        key: steps.key(),
        headers: { 'if-match': `"${draft.generation}"` },
        json: { visibility: 'public' },
      }),
    );
    const { sha256 } = (await env.DB.prepare('select sha256 from release_blobs where release_id = ? limit 1')
      .bind(release.id)
      .first<{ sha256: string }>())!;
    const host = 'https://files.example';
    const readFile = () =>
      registry.app.request(
        `${host}/releases/${release.id}/files/${sha256}`,
        { headers: { origin: ORIGIN } },
        { ...env, USER_CONTENT_ORIGIN: host },
      );
    expect(allowed(await readFile())).toBe('*');
    await registry.request(`/v0/releases/${release.id}/yank`, { method: 'POST', as: 'reads-ann', json: {} });
    const gone = await readFile();
    expect([gone.status, allowed(gone)]).toEqual([410, '*']);
  });
});

describe('what is for a signed-in author alone', () => {
  const as = 'reads-own';
  /** Creates one with the API as the author, who has not published it. */
  const draftOf = async (path: string, body: Record<string, unknown>) => {
    const ownerPublisherId = await registry.artistOf(as);
    const created = await registry.request(path, {
      method: 'POST',
      as,
      key: steps.key(),
      json: { ownerPublisherId, ...body },
    });
    expect(created.status).toBe(201);
    return `${path}/${(await json(created)).id}`;
  };

  /** Expects that the author reads `path`, unreadable from another origin, and that a visitor there learns nothing. */
  async function expectOwn(path: string) {
    const own = await registry.request(path, { as, headers: { origin: ORIGIN } });
    expect([own.status, allowed(own)], path).toEqual([200, null]);
    const visitor = await readElsewhere(path);
    expect([visitor.status, allowed(visitor)], path).toEqual([404, '*']);
  }

  test('is not readable from another origin on the routes that serve both', async () => {
    await expectOwn(await draftOf('/v0/packages', { title: 'Own Package' }));
    await expectOwn(await draftOf('/v0/courses', { slug: 'reads-own-course', name: 'Own Course', kind: 'grade' }));
    const table = await draftOf('/v0/tables', { slug: 'reads-own-table', name: 'Own Table', symbol: '★' });
    await expectOwn(table);
    await expectOwn(`${table}/revisions`);
  });

  test('is not readable from another origin for a private Release', async () => {
    const draft = await steps.readyDraft(as);
    const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as,
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'private' },
    });
    const release = await json(published);
    const { distributionId } = release;
    await expectOwn(`/v0/releases/${release.id}/manifest`);
    await expectOwn(`/v0/distributions/${distributionId}/releases/1/manifest`);
    await expectOwn(`/v0/distributions/${distributionId}`);
    // Once anyone may read it, so may any page, whoever filled the browser's cache with it.
    await registry.request(`/v0/releases/${release.id}/visibility`, {
      method: 'PUT',
      as,
      json: { visibility: 'public' },
    });
    expect(allowed(await registry.request(`/v0/releases/${release.id}/manifest`, { as }))).toBe('*');
  });
});
