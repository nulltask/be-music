import { createReplayRules } from '@be-music/player-engine/replay';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { claimAccount } from './accounts.ts';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import type { Env } from './env.ts';
import { loadPlayerStats } from './pages/stats.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

const NOW = Date.UTC(2026, 9, 13);
const HOUR = 60 * 60 * 1000;

let env: Env;
let dispose: () => Promise<void>;
let clock = NOW;
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

// 6 notes and 2 charge notes: 8 notes, 10 judgments, a maximum EX score of 20.
const chart = makeChart(['#LNMODE 2', '#00111:01010101', '#00251:01010101', '#00311:0101']);

/** Plays the chart, hitting its first `hits` notes and holding each to its end. */
async function play(cookie: string, hits: number) {
  const replay = makeReplay(chart, { noteCount: 8, hits: 8, play: { rules: createReplayRules('lr2') } });
  replay.inputs = replay.chart.notes.slice(0, hits).flatMap((note) => {
    const press = { channels: [note.channel], source: 0 };
    return [
      { timeUs: note.timeUs, action: 'down' as const, ...press },
      { timeUs: note.endTimeUs ?? note.timeUs + 50_000, action: 'up' as const, ...press },
    ];
  });
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    scoreId: string;
    results: { ruleset: string; exScore: number; noteCount: number }[];
  };
}

const rates = async (path: string, cookie: string) =>
  (await (await fetchApp(`${path}?lang=en&ruleset=lr2`, { headers: { cookie } })).text())
    .replace(/<!--.*?-->/gs, '')
    .match(/\d+\.\d\d%/g);

test('a play of a chart with charge notes is rated over the judgments of its own result', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const { user } = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
    user: { id: string };
  };
  await claimAccount(openDatabase(env.DB), user.id);
  const { scoreId, results } = await play(cookie, 5);
  const result = results.find(({ ruleset }) => ruleset === 'lr2')!;
  expect(result).toMatchObject({ exScore: 12, noteCount: 10 });

  const chartPath = `/charts/${encodeURIComponent(chart.chartFingerprint)}`;
  expect((await rates(`/scores/${scoreId}`, cookie))?.[0]).toBe('60.00%');
  // The kept personal bests, and the plays themselves.
  expect((await rates(chartPath, cookie))?.[0]).toBe('60.00%');
  const everyPlay = await fetchApp(`${chartPath}?lang=en&ruleset=lr2&every=1`, { headers: { cookie } });
  expect((await everyPlay.text()).replace(/<!--.*?-->/gs, '')).toContain('60.00%');

  const ranking = await fetchApp(`/api/v0${chartPath}/scoreboard?ruleset=lr2&anonymous=1`, { headers: { cookie } });
  expect(await ranking.json()).toMatchObject({ entries: [{ exScore: 12, noteCount: 10 }] });

  const stats = await loadPlayerStats(openDatabase(env.DB), user.id, 'lr2');
  expect(stats.averageRate).toBeCloseTo(0.6, 10);
  expect(stats.djRanks.buckets.filter(({ count }) => count > 0)).toEqual([{ key: 'B', count: 1 }]);

  const event = await fetchApp('/api/v0/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
    body: JSON.stringify({
      title: 'Weekly',
      ruleset: 'lr2',
      startsAt: NOW,
      endsAt: clock + HOUR,
      charts: [chart.chartFingerprint],
    }),
  });
  expect(event.status).toBe(201);
  expect(await event.json()).toMatchObject({
    charts: [{ noteCount: 8, judgmentCount: 10 }],
    maxEX: 20,
    ranking: [{ totalEX: 12 }],
  });
});
