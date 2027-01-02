import type { RegistryLibraryAPI } from '@be-music/registry-schema';
import type { LinkCard, LinkCardPictures } from '@be-music/service-link-preview';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { courseBody, courseRun, stageChart, submitCourse } from './test-support/courses.ts';
import {
  listChart,
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const drawn: { card: LinkCard; pictures: LinkCardPictures }[] = [];
const app = createApp({
  chartsetLookup: async () => undefined,
  drawLinkCard: async (card, pictures = {}) => {
    drawn.push({ card, pictures });
    return Uint8Array.of(0x89, 0x50, 0x4e, 0x47);
  },
});
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

const chart = makeChart(['#00111:01010101', '#00211:0101']);
const PICTURES = { stageFile: Uint8Array.of(1), banner: Uint8Array.of(2) };
let player: string;
let handle: string;
let fingerprint: string;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  env.REGISTRY = {
    chartPictures: async () => PICTURES,
    chartTracks: async () => ({}),
  } as Partial<RegistryLibraryAPI> as RegistryLibraryAPI;
  player = await signInAnonymously(fetchApp);
  handle = ((await (await fetchApp('/api/v0/me', { headers: { cookie: player } })).json()) as { handle: string })
    .handle;
  const replay = makeReplay(chart, { noteCount: 6, hits: 6 });
  replay.chart.title = 'Card Chart';
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie: player },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  const row = await env.DB.prepare('select chart_fingerprint from chart').first<{ chart_fingerprint: string }>();
  fingerprint = row!.chart_fingerprint;
}, 60_000);

beforeEach(() => {
  drawn.length = 0;
});

afterAll(async () => {
  await dispose();
});

const cookieless = { headers: { 'accept-language': 'en' } };

/** The card a page's og:image draws, asked for as a link preview does: signed out, in the address's language. */
async function cardOf(path: string) {
  const page = await (await fetchApp(path, cookieless)).text();
  const url = new URL(/<meta property="og:image" content="([^"]+)"/.exec(page)![1]!.replaceAll('&amp;', '&'));
  expect(url.pathname).toBe(`${path}/card`);
  const response = await fetchApp(url.pathname + url.search);
  expect([response.status, response.headers.get('content-type')]).toEqual([200, 'image/png']);
  expect(response.headers.get('cache-control')).toBe('public, no-cache');
  return { ...drawn.at(-1)!, version: url.searchParams.get('v') };
}

const facts = (card: LinkCard) => Object.fromEntries((card.facts ?? []).map(({ label, value }) => [label, value]));

describe('the pictures of link previews', () => {
  test("a chart's card has the pictures the Registry gives, and its players once it is listed", async () => {
    const path = `/charts/${encodeURIComponent(fingerprint)}`;
    const before = await cardOf(path);
    expect(before.card).toMatchObject({ service: 'Scoreboard', kind: 'Chart' });
    expect(before.card.title).toContain('Card Chart');
    expect(before.pictures).toEqual(PICTURES);
    expect(facts(before.card)).toMatchObject({ Notes: '6' });
    expect(facts(before.card)).not.toHaveProperty('Players');
    await listChart(env, fingerprint);
    const after = await cardOf(path);
    expect(facts(after.card)).toMatchObject({ Players: '1' });
    // The address follows the name, not the figures.
    expect(after.version).toBe(before.version);
  });

  test('a chart is drawn without pictures when the Registry does not answer', async () => {
    const { REGISTRY } = env;
    env.REGISTRY = { chartPictures: () => Promise.reject(new Error('down')) } as unknown as RegistryLibraryAPI;
    try {
      const { pictures } = await cardOf(`/charts/${encodeURIComponent(fingerprint)}`);
      expect(pictures).toEqual({});
    } finally {
      env.REGISTRY = REGISTRY;
    }
  });

  test("a player's card has their icon: generated, kept here, or served by Accounts", async () => {
    const generated = await cardOf(`/players/${handle}`);
    expect(generated.card).toMatchObject({ kind: 'Player', subtitle: `@${handle}` });
    expect(facts(generated.card)).toEqual({ Plays: '1', Charts: '1' });
    expect(new TextDecoder().decode(generated.pictures.avatar)).toMatch(/^<svg /);

    const setKey = (key: string) =>
      env.DB.prepare('update profile set avatar_key = ? where handle = ?').bind(key, handle).run();
    await env.BLOBS.put('avatars/card', Uint8Array.of(7));
    await setKey('avatars/card');
    expect((await cardOf(`/players/${handle}`)).pictures.avatar).toEqual(Uint8Array.of(7));

    const asked: string[] = [];
    env.ACCOUNTS = {
      fetch: async (input: RequestInfo | URL) => {
        asked.push(new Request(input).url);
        return new Response(Uint8Array.of(8));
      },
    };
    await setKey('https://accounts.test/profiles/x/avatar?v=1');
    expect((await cardOf(`/players/${handle}`)).pictures.avatar).toEqual(Uint8Array.of(8));
    expect(asked).toEqual(['https://accounts.test/profiles/x/avatar?v=1']);
  });

  test('a course, a chartset and an event have cards', async () => {
    const stages = [stageChart('12'), stageChart('13')];
    const run = courseRun(stages, [4, 4], { course: { name: 'Card Dan' } });
    expect((await submitCourse(fetchApp, player, courseBody(run, stages))).status).toBe(201);
    const course = await env.DB.prepare('select course_fingerprint from course').first<{
      course_fingerprint: string;
    }>();
    const courseCard = await cardOf(`/courses/${encodeURIComponent(course!.course_fingerprint)}`);
    expect(courseCard.card).toMatchObject({ kind: 'Course', title: 'Card Dan' });
    expect(facts(courseCard.card)).toMatchObject({ Stages: '2' });

    await env.DB.prepare(
      "insert into chartset (id, title, event, created_at, updated_at) values ('5', 'Card Work', 'BOF', 0, 0)",
    ).run();
    await env.DB.prepare("update chart set chartset_id = '5' where chart_fingerprint = ?").bind(fingerprint).run();
    const chartset = await cardOf('/chartsets/5');
    expect(chartset).toMatchObject({ card: { title: 'Card Work', subtitle: 'BOF' }, pictures: PICTURES });

    await env.DB.prepare(
      `insert into event (id, owner_user_id, title, description, ruleset, starts_at, ends_at, created_at)
       select 'e1', user_id, 'Card Event', '', 'lr2', 0, 1, 0 from profile where handle = ?`,
    )
      .bind(handle)
      .run();
    expect((await fetchApp('/events/e1/card')).status).toBe(404);
    env.SHOW_EVENTS = 'true';
    const event = await cardOf('/events/e1');
    expect(event.card).toMatchObject({ kind: 'Event', title: 'Card Event' });
    expect(facts(event.card)).toEqual({ Charts: '0', Players: '0', Rules: 'LR2' });
    expect(event.pictures.icon).toBeDefined();
  });

  test('what does not exist has no picture', async () => {
    for (const path of ['/charts/x', '/courses/x', '/players/nobody', '/chartsets/x', '/events/x'])
      expect((await fetchApp(`${path}/card`)).status, path).toBe(404);
  });

  test('the site card stands in where nothing draws', async () => {
    const plain = createApp({ chartsetLookup: async () => undefined });
    const response = await plain.request(`${ORIGIN}/players/${handle}/card`, {}, env);
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });
});
