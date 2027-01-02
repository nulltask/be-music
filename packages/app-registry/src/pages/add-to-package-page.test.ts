import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { MAX_BULK_RELEASES } from '../releases/visibility.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

const as = 'new-pack-ann';
const ids: Record<'open' | 'listed' | 'hidden' | 'gone' | 'foreign', string> = {
  open: '',
  listed: '',
  hidden: '',
  gone: '',
  foreign: '',
};

async function released(author: string, title: string, visibility: string): Promise<string> {
  const draft = await steps.readyDraft(author, {
    files: {
      'song/a.bms': `#TITLE ${title}\n#ARTIST ${author}\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
      'song/kick.wav': title,
    },
    config: { track: { title, artist: author } },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as: author,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
  ids.open = await released(as, 'Open Song', 'public');
  ids.listed = await released(as, 'Linked Song', 'unlisted');
  ids.hidden = await released(as, 'Hidden Song', 'private');
  ids.gone = await released(as, 'Gone Song', 'public');
  ids.foreign = await released('new-pack-bob', 'Secret of Bob', 'private');
  const yanked = await registry.request(`/v0/releases/${ids.gone}/yank`, {
    method: 'POST',
    as,
    json: { reason: 'Mistake' },
  });
  expect(yanked.status).toBe(200);
}, 60_000);
afterAll(() => dispose());

const open = (releases: readonly string[]) =>
  registry.request(
    `/studio/packages/add?${new URLSearchParams([['lang', 'en'], ...releases.map((id) => ['release', id])])}`,
    {
      as,
    },
  );
const included = (html: string) => [...html.matchAll(/name="release" value="([^"]+)"/g)].map((match) => match[1]);
const create = async (releases: readonly string[], visibility: string, title = 'Pack') =>
  registry.request('/packages', {
    method: 'POST',
    as,
    redirect: 'manual',
    body: new URLSearchParams([
      ['ownerPublisherId', await registry.artistOf(as)],
      ['title', title],
      ['visibility', visibility],
      ...releases.map((id) => ['release', id]),
    ]),
  });
const packagesNamed = (title: string) =>
  env.DB.prepare('select count(*) as n from packages where title = ?').bind(title).first<number>('n');

describe('a Package of the selected tracks', () => {
  test('is offered beside the other actions of the track list', async () => {
    const html = await (await registry.request('/studio/tracks?lang=en', { as })).text();
    expect(html).toMatch(/formmethod="get"\s+formaction="\/studio\/packages\/add"/);
    expect(html).toMatch(/formmethod="get"\s+formaction="\/studio\/transfers\/new"/);
    expect(html.match(/popovertarget="tracks-visibility"/g)).toHaveLength(1);
    // Without the script, Enter on a checkbox presses the form's first submit button, which must change nothing.
    const form = html.slice(html.indexOf('data-track-selection'));
    expect(/<button[^>]*type="submit"[^>]*>/.exec(form)![0]).toContain('data-default-action');
  });

  test('keeps the order of the list, and can be public when every track is', async () => {
    const html = await (await open([ids.open])).text();
    expect(included(html)).toEqual([ids.open]);
    expect(html).toMatch(/<option value="public" selected/);
    // With no Package yet, there is only the form for a new one.
    expect(html).not.toContain('id="existing-package-form"');
    expect(html).not.toContain('package-not-public');
    expect(included(await (await open([ids.listed, ids.open])).text())).toEqual([ids.listed, ids.open]);
  });

  test('names what it leaves out, and is not public with an unlisted track', async () => {
    const html = await (await open([ids.hidden, ids.listed, ids.gone, ids.open])).text();
    expect(included(html)).toEqual([ids.listed, ids.open]);
    expect([...html.matchAll(/data-package-blocker="([^"]+)"/g)].map((match) => match[1])).toEqual([
      'private',
      'taken-down',
    ]);
    expect(html).toMatch(/<option value="public"\s+disabled/);
    expect(html).toMatch(/<option value="unlisted" selected/);
    expect(html).toContain('id="package-not-public"');
  });

  test('tells nothing of another creator’s track, and asks for a selection without one', async () => {
    const html = await (await open([ids.foreign])).text();
    expect(html).not.toContain('Secret of Bob');
    expect(html).toContain('data-package-empty');
    expect(html).not.toContain('id="new-package-form"');
    const many = Array.from(
      { length: MAX_BULK_RELEASES + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    expect((await open(many)).status).toBe(422);
  });

  test('is created as a draft that holds the tracks', async () => {
    const response = await create([ids.listed, ids.open], 'unlisted');
    expect(response.status).toBe(303);
    const id = /\/packages\/([^/]+)\/edit/.exec(response.headers.get('location')!)![1]!;
    const draft = (await (await registry.request(`/v0/packages/${id}/draft`, { as })).json()) as {
      generation: number;
      entries: { releaseId: string }[];
    };
    expect(draft.generation).toBe(1);
    expect(draft.entries.map((entry) => entry.releaseId)).toEqual([ids.listed, ids.open]);
  });

  test('is not created at all when one of the tracks is not allowed', async () => {
    expect((await create([ids.open, ids.hidden], 'unlisted', 'Refused')).status).toBe(409);
    expect((await create([ids.listed], 'public', 'Refused')).status).toBe(409);
    expect((await create([ids.foreign], 'private', 'Refused')).status).toBe(409);
    expect(await packagesNamed('Refused')).toBe(0);
  });

  test('can be one there is: new tracks go to its end, and those it has stay', async () => {
    const idOf = (response: Response) => /\/packages\/([^/]+)\/edit/.exec(response.headers.get('location')!)![1]!;
    const linkPack = idOf(await create([ids.listed], 'unlisted', 'Link Pack'));
    const publicPack = idOf(await create([ids.open], 'public', 'Public Pack'));
    const html = await (await open([ids.open, ids.listed])).text();
    expect(html).toMatch(new RegExp(`<option value="${linkPack}"\\s*>\\s*Link Pack \\(Unlisted · 1 track\\)`));
    expect(html).toMatch(new RegExp(`<option value="${publicPack}"\\s+disabled`));

    const add = (packageId: string, releases: readonly string[], who = as) =>
      registry.request('/studio/packages/add', {
        method: 'POST',
        as: who,
        redirect: 'manual',
        body: new URLSearchParams([['packageId', packageId], ...releases.map((id) => ['release', id])]),
      });
    const entries = async (id: string) => {
      const draft = await registry.request(`/v0/packages/${id}/draft`, { as });
      return ((await draft.json()) as { entries: { releaseId: string }[] }).entries.map((entry) => entry.releaseId);
    };
    const added = await add(linkPack, [ids.open, ids.listed]);
    expect([added.status, added.headers.get('location')]).toEqual([303, `/packages/${linkPack}/edit?notice=saved`]);
    expect(await entries(linkPack)).toEqual([ids.listed, ids.open]);
    expect((await add(linkPack, [ids.open])).status).toBe(303);
    expect(await entries(linkPack)).toEqual([ids.listed, ids.open]);

    expect((await add(publicPack, [ids.listed])).status).toBe(409);
    expect((await add(linkPack, [])).status).toBe(422);
    expect((await add(linkPack, [ids.foreign], 'new-pack-bob')).status).toBe(404);
    expect(await entries(publicPack)).toEqual([ids.open]);

    // One that was taken down is no longer offered.
    await env.DB.prepare("update packages set state = 'yanked' where id = ?").bind(linkPack).run();
    expect(await (await open([ids.open])).text()).not.toContain(`<option value="${linkPack}"`);
  });
});
