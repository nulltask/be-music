import type { LinkCard, LinkCardPictures } from '@be-music/service-link-preview';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { chartPictures } from './library/scoreboard-reads.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

const MISSING = '01900000-0000-7000-8000-000000000001';
const AVATAR = 'the avatar Accounts serves';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  env = {
    ...env,
    SHOW_COURSES_AND_TABLES: 'true',
    AUTH_ISSUER: 'https://accounts.test',
    ACCOUNTS: {
      fetch: async (input: RequestInfo | URL) =>
        /\/profiles\/[^/]+\/avatar$/.test(new Request(input).url)
          ? new Response(AVATAR)
          : new Response(null, { status: 404 }),
    },
  };
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

beforeEach(() => {
  registry.state.cards.length = 0;
});

afterAll(async () => {
  await dispose();
});

const as = 'card-ann';
const text = (file: Uint8Array | undefined) => (file === undefined ? undefined : new TextDecoder().decode(file));

async function publish(
  title: string,
  options: { visibility?: string; files?: Record<string, string> } = {},
): Promise<{ releaseId: string; trackId: string }> {
  const draft = await steps.readyDraft(as, {
    rights: WEB_ONLY,
    config: { track: { title, artist: 'Ann & Bea', genre: 'TRANCE' } },
    ...(options.files === undefined ? {} : { files: options.files }),
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: options.visibility ?? 'public' },
  });
  expect(response.status).toBe(201);
  const { id } = await steps.json(response);
  await registry.runBackground();
  const row = await env.DB.prepare(
    'select d.track_id from releases r join distributions d on d.id = r.distribution_id where r.id = ?',
  )
    .bind(id)
    .first<{ track_id: string }>();
  return { releaseId: id, trackId: row!.track_id };
}

/** The card a path draws. */
async function cardAt(path: string): Promise<{ card: LinkCard; pictures: LinkCardPictures }> {
  const response = await registry.request(path);
  expect([path, response.status, response.headers.get('content-type')]).toEqual([path, 200, 'image/png']);
  expect(response.headers.get('cache-control')).toBe('public, no-cache');
  return registry.state.cards.at(-1)!;
}

const statusOf = async (path: string) => (await registry.request(path)).status;
const pictureOf = async (path: string) => {
  const page = await (await registry.request(path)).text();
  const url = new URL(/og:image" content="([^"]+)"/.exec(page)![1]!.replaceAll('&amp;', '&'));
  return { path: url.pathname, address: url.pathname + url.search };
};

const ART = {
  'song/a.bms': `#STAGEFILE Stage.bmp\n#BANNER art\\banner.png\n${TEST_CHART}`,
  'song/kick.wav': 'RIFF',
  'song/stage.BMP': 'the stage file',
  'song/art/banner.png': 'the banner',
};

describe('the pictures of link previews', () => {
  test("a track's page names its own picture, with the chart's stage file and banner", async () => {
    const { trackId, releaseId } = await publish('Card Song', { files: ART });
    const found = await pictureOf(`/artists/${as}/tracks/${trackId}`);
    expect(found.path).toBe(`/cards/tracks/${trackId}`);
    const { card, pictures } = await cardAt(found.address);
    expect(card).toMatchObject({ service: 'Registry', title: 'Card Song', subtitle: 'Ann & Bea' });
    expect(card.facts?.map(({ value }) => value)).toContain('TRANCE');
    expect([text(pictures.stageFile), text(pictures.banner)]).toEqual(['the stage file', 'the banner']);
    // Be-Music Play knows the Release by its ID, and shows the same card.
    expect(await cardAt(`/cards/releases/${releaseId}?lang=ja`)).toMatchObject({ card: { title: 'Card Song' } });
  });

  test('the background stands in for a stage file, and a picture that is missing is left out', async () => {
    const files = {
      'song/a.bms': `#BACKBMP back.png\n#BANNER none.png\n${TEST_CHART}`,
      'song/kick.wav': 'RIFF',
      'song/back.png': 'the background',
    };
    const { trackId } = await publish('Card Background', { files });
    const { pictures } = await cardAt(`/cards/tracks/${trackId}`);
    expect([text(pictures.stageFile), pictures.banner]).toEqual(['the background', undefined]);
  });

  test('the Scoreboard reads the pictures of a listed chart, and of no other', async () => {
    const files = { ...ART, 'song/a.bms': `${ART['song/a.bms']}\n#00211:01` };
    const { releaseId } = await publish('Card Chart', { files });
    const revision = await env.DB.prepare(
      `select cr.chart_fingerprint from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
       where rc.release_id = ?`,
    )
      .bind(releaseId)
      .first<{ chart_fingerprint: string }>();
    const fingerprint = revision!.chart_fingerprint;
    expect(text((await chartPictures(env, fingerprint)).stageFile)).toBe('the stage file');
    await env.DB.prepare(`update releases set visibility = 'unlisted' where id = ?`).bind(releaseId).run();
    expect(await chartPictures(env, fingerprint)).toEqual({});
    expect(await chartPictures(env, 42)).toEqual({});
  });

  test('a work that is private, held, or taken down has no picture; an unlisted one has for who has its link', async () => {
    const hidden = await publish('Card Private', { visibility: 'private' });
    expect(await statusOf(`/cards/releases/${hidden.releaseId}`)).toBe(404);
    expect(await statusOf(`/cards/tracks/${hidden.trackId}`)).toBe(404);
    const linked = await publish('Card Unlisted', { visibility: 'unlisted' });
    expect((await cardAt(`/cards/releases/${linked.releaseId}`)).card.title).toBe('Card Unlisted');
    await env.DB.prepare('update releases set held_at = 1 where id = ?').bind(linked.releaseId).run();
    expect(await statusOf(`/cards/releases/${linked.releaseId}`)).toBe(404);
  });

  test('an Artist and a Team show their avatars', async () => {
    const found = await pictureOf(`/artists/${as}`);
    const artist = await cardAt(found.address);
    expect(artist.card).toMatchObject({ title: as.toUpperCase(), subtitle: `@${as}` });
    expect([text(artist.pictures.avatar), artist.pictures.avatarShape]).toEqual([AVATAR, 'circle']);

    const created = await registry.request('/v0/teams', {
      method: 'POST',
      as,
      key: steps.key(),
      json: { slug: 'card-team', displayName: 'Card Team' },
    });
    expect(created.status).toBe(201);
    const { id } = await steps.json(created);
    const team = await cardAt(`/cards/teams/${id}`);
    expect(team.card.title).toBe('Card Team');
    expect([text(team.pictures.avatar)?.slice(0, 4), team.pictures.avatarShape]).toEqual(['<svg', 'squircle']);
  });

  test('courses and tables have pictures only where their pages are shown', async () => {
    for (const kind of ['courses', 'difficulty-tables']) {
      expect(await statusOf(`/cards/${kind}/${MISSING}`)).toBe(404);
    }
  });

  test('an unknown kind or ID has none', async () => {
    for (const path of [`/cards/tracks/${MISSING}`, `/cards/constructor/${MISSING}`, '/cards/tracks/x'])
      expect(await statusOf(path), path).toBe(404);
  });
});
