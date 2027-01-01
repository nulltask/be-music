import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { MAX_BULK_RELEASES } from '../releases/visibility.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);
afterAll(() => dispose());

/** Publishes a track of its own by `artist`, unlisted. */
async function released(as: string, title: string, artist: string, genre: string): Promise<string> {
  const draft = await steps.readyDraft(as, {
    files: {
      'song/a.bms': `#TITLE ${title}\n#ARTIST ${artist}\n#GENRE ${genre}\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
      'song/kick.wav': title,
    },
    config: { track: { title, artist, genre } },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'unlisted' },
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

const read = async (as: string, query = '') =>
  (await registry.request(`/studio/tracks?lang=en${query}`, { as })).text();

const change = (as: string, fields: readonly (readonly [string, string])[]) =>
  registry.request('/studio/tracks/visibility', {
    method: 'POST',
    as,
    redirect: 'manual',
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields.map(([name, value]) => [name, value])).toString(),
  });

const visibilities = async (ids: readonly string[]) => {
  const { results } = await env.DB.prepare(
    'select id, visibility from releases where id in (select value from json_each(?))',
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; visibility: string }>();
  return ids.map((id) => results.find((row) => row.id === id)?.visibility);
};

/** The titles of the list's rows. */
const titles = (html: string) =>
  [...html.slice(html.indexOf('id="registration-list"')).matchAll(/ title="((?:Moon|Festival|Gone)[^"]*)"/g)].map(
    (match) => match[1],
  );

describe('Manage tracks', () => {
  const as = 'manage-many';
  let moon: string;
  let festival: string;
  let gone: string;

  beforeAll(async () => {
    moon = await released(as, 'Moon', 'Ann', 'Ｔｅｃｈｎｏ');
    festival = await released(as, 'Festival', 'Bob', 'House');
    gone = await released(as, 'Gone', 'Ann', 'House');
    const yanked = await registry.request(`/v0/releases/${gone}/yank`, {
      method: 'POST',
      as,
      json: { reason: 'Mistake' },
    });
    expect(yanked.status).toBe(200);
  }, 60_000);

  test('leaves out what was taken down until asked for it', async () => {
    const list = await read(as);
    expect(titles(list).sort()).toEqual(['Festival', 'Moon']);
    expect(list).toContain('data-registration-total>2 tracks<');
    expect(list).toMatch(/href="\/studio\/tracks\?takenDown=1"[^>]*>Show 1 taken down</);
    const all = await read(as, '&takenDown=1');
    expect(titles(all).sort()).toEqual(['Festival', 'Gone', 'Moon']);
    expect(all).toContain('Hide taken down tracks');
    const overview = await (await registry.request('/studio?lang=en', { as })).text();
    expect(overview).toContain('data-studio-total>2 tracks<');
  });

  test('searches the title, the artist and the genre, as the public search compares them', async () => {
    expect(titles(await read(as, '&q=ann'))).toEqual(['Moon']);
    expect(titles(await read(as, '&q=ann&takenDown=1')).sort()).toEqual(['Gone', 'Moon']);
    expect(titles(await read(as, '&q=TECHNO'))).toEqual(['Moon']);
    expect(titles(await read(as, '&q=festi'))).toEqual(['Festival']);
    const none = await read(as, '&q=100%25');
    expect(none).toContain('No tracks match your search.');
    expect(none).toContain('role="search"');
  });

  test('finds a draft that is not registered yet', async () => {
    const draft = await steps.readyDraft('manage-draft', {
      config: { track: { title: 'Moonrise', artist: 'Cat', genre: 'Jazz' } },
    });
    expect(await read('manage-draft', '&q=cat')).toContain(`/drafts/${draft.id}`);
    expect(await read('manage-draft', '&q=dog')).not.toContain(`/drafts/${draft.id}`);
  });

  test('changes the selected tracks, and names those that did not change', async () => {
    const response = await change(as, [
      ['release', moon],
      ['release', festival],
      ['release', gone],
      ['visibility', 'public'],
      ['q', 'o'],
      ['takenDown', '1'],
    ]);
    expect(response.status).toBe(303);
    const location = response.headers.get('location')!;
    expect(location.replace(/&at=\d+/, '')).toBe(
      `/studio/tracks?q=o&takenDown=1&visibility=public&changed=2&failed=${gone}`,
    );
    expect(await visibilities([moon, festival, gone])).toEqual(['public', 'public', 'unlisted']);
    const page = await (await registry.request(`${location}&lang=en`, { as })).text();
    expect(page).toContain('2 tracks are now public.');
    expect(page).toContain('Couldn’t change these tracks: Gone.');
  });

  test('changes nothing of another author, without a selection, or beyond what one request takes', async () => {
    await registry.artistOf('manage-other');
    const other = await change('manage-other', [
      ['release', moon],
      ['visibility', 'private'],
    ]);
    expect(other.headers.get('location')).toMatch(new RegExp(`changed=0&at=\\d+&failed=${moon}`));
    expect((await change(as, [['visibility', 'private']])).status).toBe(422);
    expect((await change(as, [['release', moon]])).status).toBe(422);
    const many = Array.from(
      { length: MAX_BULK_RELEASES + 1 },
      (_, i) => ['release', `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`] as const,
    );
    expect((await change(as, [['release', moon], ...many, ['visibility', 'private']])).status).toBe(422);
    expect(await visibilities([moon])).toEqual(['public']);
  });
});
