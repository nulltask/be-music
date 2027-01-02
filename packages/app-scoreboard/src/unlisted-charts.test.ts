import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { rivalChartsQuery } from './api/schemas.ts';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { listedChartSummaries, listedChartsets } from './registry-reads.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

/**
 * Nobody learns that someone else played a chart not listed yet (docs/scoreboard.md section 7). Rather than looking for
 * one leak after another, these tests ask every readable route the same question before and after another player plays
 * such a chart: an answer that changed has told of the play.
 */

const NOW = Date.UTC(2026, 11, 30);
const app = createApp({
  now: () => NOW,
  chartsetLookup: async () => undefined,
  // What a link preview's picture says, in place of the picture.
  drawLinkCard: async (card) => new TextEncoder().encode(JSON.stringify(card)),
});
let env: Env;
let dispose: () => Promise<void>;
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  env = {
    ...bindings.env,
    ENABLE_PUBLIC_API: 'true',
    SHOW_COURSE_RUNS: 'true',
    SHOW_REFERENCE_SCORES: 'true',
    SHOW_TABLE_PROGRESS: 'true',
  };
});
afterAll(async () => {
  await dispose();
});

/** What fills the parameters of a route. */
interface Subject {
  /** The players whose own pages are read. */
  handles: readonly string[];
  chartFingerprint: string;
  chartsetId: string;
  scoreId: string;
  fileSha256: string;
}

/** Every route, in {@link READS} or {@link NOT_ABOUT_CHART_PLAYS}. A new route fails the test until it is in one. */
const READS: Readonly<Record<string, (subject: Subject) => readonly string[]>> = {
  '/': () => ['/', '/?anonymous=1'],
  '/scores/:id': ({ scoreId }) => [`/scores/${scoreId}`],
  '/charts/:chartFingerprint': ({ chartFingerprint, fileSha256 }) =>
    ['', '?anonymous=1', '?every=1', '?device=unknown', `?file=${fileSha256}`, '?rivals=1', '?assisted=1'].map(
      (query) => `/charts/${chartFingerprint}${query}`,
    ),
  '/charts/:id/card': ({ chartFingerprint }) => [`/charts/${chartFingerprint}/card`],
  '/chartsets/:id/card': ({ chartsetId }) => [`/chartsets/${chartsetId}/card`],
  '/players/:id/card': ({ handles }) => handles.map((handle) => `/players/${handle}/card`),
  '/chartsets/:id': ({ chartsetId }) => [`/chartsets/${chartsetId}`],
  '/notifications': () => ['/notifications'],
  '/notifications/*': () => ['/notifications/recent'],
  '/players/:handle': ({ handles }) => handles.map((handle) => `/players/${handle}`),
  '/embed/charts/:chartFingerprint': ({ chartFingerprint }) => [`/embed/charts/${chartFingerprint}`],
  '/api/public/v0/charts/:chartFingerprint': ({ chartFingerprint }) => [`/api/public/v0/charts/${chartFingerprint}`],
  '/api/v0/me': () => ['/api/v0/me'],
  '/api/v0/me/summary': () => ['/api/v0/me/summary'],
  '/api/v0/me/rivals/:handle/charts': ({ handles }) =>
    handles.flatMap((handle) =>
      rivalChartsQuery.entries.view.options.map(
        (view) => `/api/v0/me/rivals/${handle}/charts?ruleset=lr2&view=${view}`,
      ),
    ),
  '/api/v0/me/near': () => ['/api/v0/me/near?ruleset=lr2'],
  '/api/v0/me/overtaken': () => ['/api/v0/me/overtaken?ruleset=lr2'],
  '/api/v0/scores/:id': ({ scoreId }) => [`/api/v0/scores/${scoreId}`],
  '/api/v0/charts/:chartFingerprint/scoreboard': ({ chartFingerprint }) =>
    ['', '&anonymous=1', '&rivals=1'].map(
      (query) => `/api/v0/charts/${chartFingerprint}/scoreboard?ruleset=lr2${query}`,
    ),
  '/api/v0/charts/:chartFingerprint/scoreboard/me': ({ chartFingerprint }) => [
    `/api/v0/charts/${chartFingerprint}/scoreboard/me?ruleset=lr2`,
  ],
  '/api/v0/charts/:chartFingerprint/opponents': ({ chartFingerprint }) => [
    `/api/v0/charts/${chartFingerprint}/opponents?ruleset=lr2`,
  ],
};

/** Routes that tell nothing of the plays of a chart, and why. */
const NOT_ABOUT_CHART_PLAYS: Readonly<Record<string, readonly string[]>> = {
  'an account, a session or a setting': [
    '/api/auth/*',
    '/api/v0/me/blocks',
    '/api/v0/me/rivals',
    '/players/:handle/avatar',
    '/rivals',
    '/settings',
    '/lang/:locale',
    '/ruleset/:ruleset',
  ],
  'only for moderators, who see every play': ['/admin'],
  'one play, whose own link names it': ['/api/v0/scores/:id/replay', '/scores/:id/card'],
  'course runs, whose courses are all public': [
    '/api/v0/course-scores',
    '/api/v0/course-scores/:id',
    '/api/v0/course-scores/:id/replay',
    '/api/v0/courses/:courseFingerprint',
    '/api/v0/courses/:courseFingerprint/scoreboard',
    '/api/v0/courses/:courseFingerprint/scoreboard/me',
    '/course-scores/:id',
    '/course-scores/:id/card',
    '/courses/:courseFingerprint',
    '/courses/:id/card',
  ],
  'tables, whose charts are listed': [
    '/api/v0/tables',
    '/api/v0/players/:handle/tables/:tableId',
    '/players/:handle/tables/:tableId',
  ],
  'events, whose players joined to be ranked': [
    '/api/v0/events/:id',
    '/api/v0/me/events',
    '/events',
    '/events/:id',
    '/events/:id/card',
  ],
  'what the Registry answers': [
    '/api/v0/library/contains',
    '/api/v0/library/subscriptions',
    '/api/v0/library/subscriptions/:type/:id',
    '/creators/:kind/:id',
  ],
  'fixed content': [
    '/*',
    '/about',
    '/api-reference',
    '/api/public/v0/openapi.json',
    '/api/v0/openapi.json',
    '/help',
    '/manifest.webmanifest',
    '/references',
    '/sw.js',
  ],
};

const readableRoutes = [...new Set(app.routes.filter(({ method }) => method === 'GET').map(({ path }) => path))].filter(
  (path) => !path.startsWith('/assets/'),
);

/** Every answer the routes give `viewer` about the subject, by request. */
async function answersTo(viewer: Player | undefined, subject: Subject): Promise<Record<string, string>> {
  const headers: Record<string, string> = viewer === undefined ? {} : { cookie: viewer.cookie };
  const requests = [
    ...Object.values(READS).flatMap((paths) => paths(subject).map((path) => ({ name: path, path, init: { headers } }))),
    {
      name: 'POST /api/v0/charts/summaries',
      path: '/api/v0/charts/summaries',
      init: {
        method: 'POST',
        headers: { ...headers, origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ ruleset: 'lr2', chartFingerprints: [subject.chartFingerprint] }),
      },
    },
  ];
  const answers = requests.map(async ({ name, path, init }) => {
    const response = await fetchApp(path, init);
    // The ids of a page's help cards count up over the pages rendered.
    const text = (await response.text()).replace(/\b(help-[a-z-]+)-\d+/g, '$1');
    return [name, `${response.status} ${text}`] as const;
  });
  return Object.fromEntries(await Promise.all(answers));
}

describe('a play of a chart not listed yet', () => {
  test('is looked for in every readable route', () => {
    const known = [...Object.keys(READS), ...Object.values(NOT_ABOUT_CHART_PLAYS).flat()];
    expect(known.sort()).toEqual([...readableRoutes].sort());
  });

  test('changes no answer to anyone but its player', async () => {
    const [me, other, stranger] = [await signIn(), await signIn(), await signIn()];
    const { chartFingerprint, fileSha256 } = await unlistedChart('not-listed-yet');
    const scoreId = await addPlay(me, chartFingerprint, { ex: 100, lamp: 'EASY', at: NOW - 10_000, fileSha256 });
    const handles = [me.handle, other.handle];
    const subject = { handles, chartFingerprint, chartsetId: 'not-listed-yet', scoreId, fileSha256 };
    const viewers = { 'its other player': me, 'another player': stranger, 'nobody signed in': undefined };

    const { before, after } = await aroundPlay(other, subject, viewers);
    // A comparison of errors would pass.
    const told = before['its other player']!;
    expect(told[`/scores/${scoreId}`]).toMatch(/^200 /);
    expect(told[`/players/${me.handle}`]).toContain('not-listed-yet');
    expect(told[`/players/${me.handle}/card`]).toMatch(/^200 \{/);
    expect(told[`/charts/${chartFingerprint}/card`]).toMatch(/^200 \{/);
    expect(told[`/api/v0/charts/${chartFingerprint}/scoreboard/me?ruleset=lr2`]).toMatch(/^200 /);
    expect(changes(before, after)).toEqual([]);
  });

  test('changes no answer to a player whose rival it is, until they have a record on the chart', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const { chartFingerprint, fileSha256 } = await unlistedChart('a-rival-plays');
    const handles = [rival.handle];
    const subject = { handles, chartFingerprint, chartsetId: 'a-rival-plays', scoreId: 'none', fileSha256 };
    const { before, after } = await aroundPlay(rival, subject, { me });
    expect(changes(before, after)).toEqual([]);

    await addPlay(me, chartFingerprint, { ex: 100, at: NOW - 10_000, fileSha256 });
    const told = await answersTo(me, subject);
    expect(told[`/api/v0/charts/${chartFingerprint}/opponents?ruleset=lr2`]).toContain(rival.handle);
    expect(told[`/api/v0/me/rivals/${rival.handle}/charts?ruleset=lr2&view=recent`]).toContain(chartFingerprint);
  });
});

/** A chart that stays unlisted however many play it, in a chartset of its own. */
async function unlistedChart(name: string): Promise<{ chartFingerprint: string; fileSha256: string }> {
  const chartFingerprint = await addChart(name, 100, 'provisional');
  await env.DB.prepare('insert into chartset (id, title) values (?1, ?1)').bind(name).run();
  await env.DB.prepare('update chart set chartset_id = ? where chart_fingerprint = ?')
    .bind(name, chartFingerprint)
    .run();
  return { chartFingerprint, fileSha256: 'ab'.repeat(32) };
}

type Answers = Record<string, Record<string, string>>;

/**
 * What each viewer and the Registry are told of the subject before and after `player` plays its chart. The play is moved
 * there from another unlisted chart, so that how many plays the player has does not change.
 */
async function aroundPlay(
  player: Player,
  subject: Subject,
  viewers: Readonly<Record<string, Player | undefined>>,
): Promise<{ before: Answers; after: Answers }> {
  const { chartFingerprint, fileSha256 } = subject;
  // Guests are left out of many lists, so a play by one would be told of in fewer of them.
  await env.DB.prepare('update user set is_anonymous = 0').run();
  const answers = async (): Promise<Answers> => ({
    ...Object.fromEntries(
      await Promise.all(Object.entries(viewers).map(async ([name, who]) => [name, await answersTo(who, subject)])),
    ),
    'the Registry': {
      summaries: JSON.stringify(await listedChartSummaries(env.DB, [chartFingerprint])),
      chartsets: JSON.stringify(await listedChartsets(env.DB, [chartFingerprint])),
    },
  });

  const elsewhere = await addChart(`${chartFingerprint}-elsewhere`, 100, 'provisional');
  const id = await addPlay(player, elsewhere, { ex: 101, lamp: 'HARD', at: NOW - 5000, fileSha256 });
  const before = await answers();
  await env.DB.batch([
    env.DB.prepare('update score set chart_fingerprint = ? where id = ?').bind(chartFingerprint, id),
    env.DB.prepare('update best_score set chart_fingerprint = ? where best_ex_score_id = ?').bind(chartFingerprint, id),
  ]);
  return { before, after: await answers() };
}

/** The requests answered differently, as `viewer: request`. */
const changes = (before: Answers, after: Answers): string[] =>
  Object.entries(before).flatMap(([viewer, told]) =>
    Object.keys(told)
      .filter((request) => after[viewer]![request] !== told[request])
      .map((request) => `${viewer}: ${request}`),
  );
