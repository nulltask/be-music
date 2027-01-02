import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { draftSteps } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
let annId: string;
let bobId: string;
/** Ann's drafts: a prepared one, and one published privately. */
let ready: string;
let hidden: string;
let packageId: string;

const studio = () => `/admin/studio/${annId}`;
const get = (path: string, as?: string) =>
  registry.request(path, { ...(as === undefined ? {} : { as }), redirect: 'manual' });
const read = async (path: string, as = 'mod') => {
  const response = await get(path, as);
  expect(response.status, path).toBe(200);
  return response.text();
};
/** The page without its header, whose account menu has forms of its own. */
const mainOf = (page: string) => /<main[^]*<\/main>/.exec(page)![0];
const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod', SHOW_COURSES_AND_TABLES: 'true' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
  annId = await registry.artistOf('ann');
  bobId = await registry.artistOf('bob');
  const named = (title: string) => ({ config: { track: { title, artist: 'Ann' } } });
  ready = (await steps.readyDraft('ann', named('Prepared song'))).id;
  const published = await steps.readyDraft('ann', named('Hidden song'));
  hidden = published.id;
  const released = await registry.request(`/v0/drafts/${hidden}/publish`, {
    method: 'POST',
    as: 'ann',
    key: steps.key(),
    headers: { 'if-match': `"${published.generation}"` },
    json: { visibility: 'private' },
  });
  expect(released.status).toBe(201);
  const created = await post('/packages', 'ann', { ownerPublisherId: annId, title: 'Secret pack' });
  packageId = /\/packages\/([^/]+)\/edit/.exec(created.headers.get('location')!)![1]!;
  await post('/courses', 'ann', { ownerPublisherId: annId, name: 'Ann course', kind: 'grade' });
}, 60_000);

afterAll(() => dispose());

describe('a moderator reading another’s Studio', () => {
  test('finds it from the moderators’ page, a search and the public page', async () => {
    expect(await read('/admin')).toContain('action="/admin/studio"');
    const slug = (await env.DB.prepare('select slug from publishers where id = ?').bind(annId).first<string>('slug'))!;
    expect(await read(`/admin/studio?q=${encodeURIComponent(`@${slug}`)}`)).toContain(`href="${studio()}"`);
    expect(await read('/admin/studio?q=nobody-at-all')).not.toContain('/admin/studio/');
    expect(await read(`/artists/${slug}`)).toContain(`href="${studio()}"`);
    expect(await read(`/artists/${slug}`, 'bob')).not.toContain('data-moderated-studio');
  });

  test('sees the drafts and private works of that Publisher alone', async () => {
    const overview = await read(studio());
    for (const shown of ['Prepared song', 'Hidden song', 'Secret pack', 'Ann course']) {
      expect(overview).toContain(shown);
    }
    expect(overview).toContain(`href="${studio()}/drafts/${ready}"`);
    expect(overview).toContain(`href="${studio()}/packages/${packageId}"`);
    expect(await read(`${studio()}/tracks`)).toContain('Hidden song');
    const found = await read(`${studio()}/tracks?q=prepared`);
    expect(found).toContain('Prepared song');
    expect(found).not.toContain('Hidden song');
    expect(await read(`${studio()}/packages`)).toContain('Secret pack');
    expect(await read(`${studio()}/courses`)).toContain('Ann course');
    expect(await read(`${studio()}/tables`)).not.toContain('Ann course');
    const bobs = await read(`/admin/studio/${bobId}`);
    expect(bobs).not.toContain('Prepared song');
    expect(bobs).not.toContain('Secret pack');
  });

  test('reads a registration and a Package', async () => {
    const draft = await read(`${studio()}/drafts/${ready}`);
    expect(draft).toContain('song/a.bms');
    expect(draft).toContain('Declared as the author');
    expect(draft).not.toContain('[object');
    expect(draft).toContain(`src="${studio()}/drafts/${ready}/preview-embed"`);
    const preview = await get(`${studio()}/drafts/${ready}/preview-embed`, 'mod');
    expect(preview.status).toBe(302);
    expect(preview.headers.get('location')).toContain('embed/?release=');
    expect(await read(`${studio()}/drafts/${hidden}`)).toContain('data-release-id');
    expect(await read(`${studio()}/packages/${packageId}`)).toContain('Secret pack');
  });

  test('is offered nothing that changes a work, and the author’s own routes refuse', async () => {
    for (const path of [
      '',
      '/tracks',
      '/packages',
      '/drafts/' + ready,
      '/drafts/' + hidden,
      '/packages/' + packageId,
    ]) {
      const main = mainOf(await read(studio() + path));
      expect(main).not.toMatch(/method="post"/i);
      expect(main).not.toContain('hx-post');
      expect(main).not.toMatch(/href="\/(drafts|studio)\b/);
    }
    expect((await get(`/drafts/${ready}`, 'mod')).status).toBe(404);
    expect((await get(`/v0/drafts/${ready}`, 'mod')).status).toBe(404);
    expect((await post(`/drafts/${ready}/archive`, 'mod', {})).status).toBe(404);
    expect((await post(`${studio()}/drafts/${ready}`, 'mod', {})).status).toBe(404);
  });

  test('does not open a work under a Publisher it is not of', async () => {
    const other = `/admin/studio/${bobId}`;
    expect((await get(`${other}/drafts/${ready}`, 'mod')).status).toBe(404);
    expect((await get(`${other}/drafts/${ready}/preview-embed`, 'mod')).status).toBe(404);
    expect((await get(`${other}/packages/${packageId}`, 'mod')).status).toBe(404);
    expect((await get('/admin/studio/nope', 'mod')).status).toBe(404);
  });
});

test('anyone else, the Publisher’s own author included, finds no such page', async () => {
  const paths = [
    '',
    '/tracks',
    '/packages',
    '/courses',
    '/tables',
    `/drafts/${ready}`,
    `/drafts/${ready}/preview-embed`,
  ];
  for (const path of ['/admin/studio', ...paths.map((end) => studio() + end), `${studio()}/packages/${packageId}`]) {
    for (const as of [undefined, 'ann', 'bob']) expect((await get(path, as)).status, `${as} ${path}`).toBe(404);
  }
});
