import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { md5HexOfBytes } from '@be-music/shared-utils/hash';
import { draftSteps, TEST_CHART, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { pageSlug, parsePagePath } from './page-subject.ts';

let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  registry = createTestRegistry(bindings.env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
let keys = 0;
const key = () => `page-subject-${(keys += 1)}`;

const resolve = (path: string) => registry.request(`/v0/pages/resolve?path=${encodeURIComponent(path)}`);

/** Creates a Package, Course or difficulty table of `as` with `entries` in its draft; publishes it with `publish`. */
async function created(as: string, kind: 'packages' | 'courses' | 'tables', body: object, entries: object) {
  const made = await registry.request(`/v0/${kind}`, {
    method: 'POST',
    as,
    key: key(),
    json: { ownerPublisherId: await registry.artistOf(as), ...body },
  });
  if (made.status !== 201) throw new Error(`create: ${made.status} ${await made.text()}`);
  const { id } = await json(made);
  const generation = async () => (await json(await registry.request(`/v0/${kind}/${id}/draft`, { as }))).generation;
  const edited = await registry.request(`/v0/${kind}/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${await generation()}"` },
    json: entries,
  });
  if (edited.status !== 200) throw new Error(`edit: ${edited.status} ${await edited.text()}`);
  const publish = async () => {
    const published = await registry.request(`/v0/${kind}/${id}/publish`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': `"${await generation()}"` },
    });
    if (published.status !== 201) throw new Error(`publish: ${published.status} ${await published.text()}`);
    await registry.runBackground();
  };
  return { id: id as string, publish };
}

describe('pageSlug', () => {
  test('keeps what a page can be under, in lowercase', () => {
    expect(pageSlug('Ann_01')).toBe('ann_01');
    expect(pageSlug('音')).toBe('音');
    expect(pageSlug('a'.repeat(64))).toHaveLength(64);
    for (const segment of ['', 'a'.repeat(65), 'a b', 'a/b', 'a\n']) expect(pageSlug(segment)).toBeUndefined();
  });
});

describe('parsePagePath', () => {
  test('reads the kind and the slug of a public page', () => {
    expect(parsePagePath('/artists/Ann')).toEqual({ type: 'artist', slug: 'ann' });
    expect(parsePagePath('/users/ann')).toEqual({ type: 'artist', slug: 'ann' });
    expect(parsePagePath('/teams/duo')).toEqual({ type: 'team', slug: 'duo' });
    expect(parsePagePath('/packages/best')).toEqual({ type: 'package', slug: 'best' });
    expect(parsePagePath('/courses/dan')).toEqual({ type: 'course', slug: 'dan' });
    expect(parsePagePath('/tables/insane/')).toEqual({ type: 'table', slug: 'insane' });
    expect(parsePagePath('/artists/%E9%9F%B3')).toEqual({ type: 'artist', slug: '音' });
  });

  test('refuses other paths', () => {
    for (const path of [
      '',
      '/',
      'artists/ann',
      'x/artists/ann',
      '/artists',
      '/artists/',
      '/artists/ann/tracks',
      '/tables/insane//',
      '/tables/insane/header.json',
      '/constructor/ann',
      '/artists/%zz',
      '/artists/a%2Fb',
      'https://registry.example/artists/ann',
    ]) {
      expect(parsePagePath(path), path).toBeUndefined();
    }
  });
});

describe('GET /v0/pages/resolve', () => {
  test('names an Artist and a Team by slug, and by ID as their pages do', async () => {
    const artist = await registry.artistOf('page-ann');
    const team = await json(
      await registry.request('/v0/teams', {
        method: 'POST',
        as: 'page-ann',
        key: key(),
        json: { slug: 'page-duo', displayName: 'Duo' },
      }),
    );
    const response = await resolve('/artists/Page-Ann');
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
    const ann = { type: 'artist', id: artist, name: 'PAGE-ANN' };
    expect(await json(response)).toEqual(ann);
    expect(await json(await resolve('/users/page-ann'))).toEqual(ann);
    expect(await json(await resolve(`/artists/${artist}`))).toEqual(ann);
    expect(await json(await resolve('/teams/page-duo'))).toEqual({ type: 'team', id: team.id, name: 'Duo' });
    // A slug names one kind only.
    expect((await resolve('/teams/page-ann')).status).toBe(404);
  });

  test('names a Package, a Course and a table once anyone may read them', async () => {
    const as = 'page-ben';
    const draft = await steps.readyDraft(as, { rights: WEB_ONLY, config: { track: { title: 'One', artist: as } } });
    const release = await json(
      await registry.request(`/v0/drafts/${draft.id}/publish`, {
        method: 'POST',
        as,
        key: key(),
        headers: { 'if-match': `"${draft.generation}"` },
        json: { visibility: 'public' },
      }),
    );
    await registry.runBackground();
    const md5 = md5HexOfBytes(new TextEncoder().encode(TEST_CHART));
    const made = {
      package: await created(
        as,
        'packages',
        { slug: 'page-best', title: 'Best' },
        { entries: [{ releaseId: release.id }] },
      ),
      course: await created(
        as,
        'courses',
        { slug: 'page-dan', name: 'Dan', kind: 'grade' },
        { stages: [{ md5, title: 'Stage' }] },
      ),
      table: await created(
        as,
        'tables',
        { slug: 'page-insane', name: 'Insane', symbol: '★' },
        { entries: [{ md5, level: '1', title: 'Elsewhere', url: 'https://example.com/song' }] },
      ),
    };
    const pages = [
      ['/packages/page-best', { type: 'package', id: made.package.id, name: 'Best' }],
      ['/courses/page-dan', { type: 'course', id: made.course.id, name: 'Dan' }],
      [`/courses/${made.course.id}`, { type: 'course', id: made.course.id, name: 'Dan' }],
      ['/tables/page-insane/', { type: 'table', id: made.table.id, name: 'Insane' }],
    ] as const;
    // Even their author gets no answer for a draft: what the player adds is the published one.
    for (const [path] of pages) expect((await resolve(path)).status, path).toBe(404);
    const asAuthor = await registry.request('/v0/pages/resolve?path=/packages/page-best', { as });
    expect(asAuthor.status).toBe(404);
    for (const { publish } of Object.values(made)) await publish();
    for (const [path, subject] of pages) expect(await json(await resolve(path)), path).toEqual(subject);
  });

  test('says what is wrong with a path, readable from another origin', async () => {
    const missing = await registry.request('/v0/pages/resolve');
    expect(missing.status).toBe(400);
    expect(missing.headers.get('access-control-allow-origin')).toBe('*');
    for (const path of ['/artists/page-nobody', '/packages/page-none', '/studio/packages', '/']) {
      const response = await resolve(path);
      expect(response.status, path).toBe(404);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
    }
  });
});
