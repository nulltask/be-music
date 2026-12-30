import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import type { Env } from './env.ts';
import { mergeAccount } from './merge-account.ts';
import { recomputeBests } from './scoring/bests.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import { interceptCalls } from './test-support/database.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

// The personal bests follow from the stored plays, whatever happens while plays are hidden, shown or moved: the database
// can be lost at any call on the way, and another play can be stored ahead of any.

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 11, 30);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit, bindings: Env = env): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, bindings));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(() => dispose());

/** Presses every key a little later than the plays before did: a play with their inputs would be theirs. */
let submitted = 0;
function pressLater({ inputs }: BeMusicReplay): void {
  for (const input of inputs) input.timeUs += submitted * 10;
}

interface Submitted {
  id: string;
  fingerprint: string;
}

const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);
async function submitPlay(cookie: string, exScore: number): Promise<Submitted> {
  submitted += 1;
  const replay = makeReplay(chart, { noteCount: 10, hits: exScore / 2 });
  pressLater(replay);
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  const { scoreId, chartFingerprint } = (await response.json()) as { scoreId: string; chartFingerprint: string };
  return { id: scoreId, fingerprint: chartFingerprint };
}

const stages = [stageChart('12'), stageChart('13')];
async function submitRun(cookie: string, exScore: number): Promise<Submitted> {
  submitted += 1;
  const run = courseRun(stages, [10, exScore / 2 - 10], { tamper: pressLater });
  const response = await submitCourse(fetchApp, cookie, courseBody(run, stages));
  expect(response.status).toBe(201);
  const { courseScoreId, courseFingerprint } = (await response.json()) as CourseOutcome;
  return { id: courseScoreId, fingerprint: courseFingerprint };
}

describe.each([
  { kind: 'play', submit: submitPlay, scores: 'scores', rankings: 'charts', low: 10, middle: 14, high: 20 },
  {
    kind: 'course run',
    submit: submitRun,
    scores: 'course-scores',
    rankings: 'courses',
    low: 36,
    middle: 38,
    high: 40,
  },
])('the bests around a hidden $kind', ({ submit, scores, rankings, low, middle, high }) => {
  const setHidden = (cookie: string, id: string, hidden: boolean, bindings: Env = env) =>
    fetchApp(
      `/api/v0/${scores}/${id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({ hidden }),
      },
      bindings,
    );
  const best = async (cookie: string, fingerprint: string) =>
    (
      await fetchApp(`/api/v0/${rankings}/${encodeURIComponent(fingerprint)}/scoreboard/me?ruleset=lr2`, {
        headers: { cookie },
      })
    ).json();

  test.each([true, false])(
    'follow a change to hidden: %s that failed at any step, once it is retried',
    async (hidden) => {
      let failed = true;
      let steps = 0;
      for (let failAt = 1; failed; failAt += 1) {
        const cookie = await signInAnonymously(fetchApp);
        const shown = await submit(cookie, low);
        const changed = await submit(cookie, high);
        if (!hidden) expect((await setHidden(cookie, changed.id, true)).status).toBe(200);

        // The database is lost at the `failAt`-th call; the last round reaches the end.
        let calls = 0;
        const DB = interceptCalls(env.DB, async () => {
          calls += 1;
          if (calls === failAt) throw new Error('D1_ERROR: network connection lost');
        });
        failed = (await setHidden(cookie, changed.id, hidden, { ...env, DB })).status !== 200;
        if (failed) steps += 1;
        const retried = await setHidden(cookie, changed.id, hidden);
        expect(await retried.json()).toEqual({ id: changed.id, hidden });
        expect(await best(cookie, shown.fingerprint)).toMatchObject(
          hidden
            ? { exScore: low, exScoreId: shown.id, playCount: 1 }
            : { exScore: high, exScoreId: changed.id, playCount: 2 },
        );
      }
      expect(steps).toBeGreaterThan(1);
    },
  );

  test('count another one stored at any step of the change', async () => {
    let reached = true;
    let steps = 0;
    for (let storeAt = 1; reached; storeAt += 1) {
      const cookie = await signInAnonymously(fetchApp);
      const { fingerprint } = await submit(cookie, low);
      const changed = await submit(cookie, middle);

      let calls = 0;
      let stored: Submitted | undefined;
      const DB = interceptCalls(env.DB, async () => {
        calls += 1;
        if (calls === storeAt) stored = await submit(cookie, high);
      });
      expect((await setHidden(cookie, changed.id, true, { ...env, DB })).status).toBe(200);
      reached = stored !== undefined;
      if (reached) steps += 1;
      expect(await best(cookie, fingerprint)).toMatchObject(
        reached ? { exScore: high, exScoreId: stored!.id, playCount: 2 } : { exScore: low, playCount: 1 },
      );
    }
    expect(steps).toBeGreaterThan(1);
  });
});

test.each(['guest', 'receiver'])('the bests around a merge count a play the %s stores at any step', async (player) => {
  const userIdOf = async (cookie: string) =>
    ((await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as { user: { id: string } }).user
      .id;
  let reached = true;
  let steps = 0;
  for (let storeAt = 1; reached; storeAt += 1) {
    const cookies = { guest: await signInAnonymously(fetchApp), receiver: await signInAnonymously(fetchApp) };
    const guest = await userIdOf(cookies.guest);
    const receiver = await userIdOf(cookies.receiver);
    await submitPlay(cookies.guest, 10);
    await submitRun(cookies.receiver, 36);

    let calls = 0;
    reached = false;
    const DB = interceptCalls(env.DB, async () => {
      calls += 1;
      if (calls !== storeAt) return;
      reached = true;
      const cookie = cookies[player as 'guest' | 'receiver'];
      await submitPlay(cookie, 20);
      await submitRun(cookie, 40);
    });
    await mergeAccount(openDatabase(DB), guest, receiver);
    if (reached) steps += 1;

    // Whoever holds the late play now, recomputing every best changes none.
    const bests = async () => {
      const [charts, courses] = await env.DB.batch(
        ['best_score', 'course_best_score'].map((table) =>
          env.DB.prepare(
            `select user_id, ruleset, best_ex, best_ex_score_id, play_count from ${table}
             where user_id in (?, ?) order by user_id, ruleset`,
          ).bind(guest, receiver),
        ),
      );
      return [charts!.results, courses!.results];
    };
    const merged = await bests();
    const db = openDatabase(env.DB);
    const scope = { userIds: [guest, receiver] };
    await db.batch([...recomputeBests(db, 'chart', scope, 1), ...recomputeBests(db, 'course', scope, 1)]);
    expect(merged, `stored at step ${storeAt}`).toEqual(await bests());
    expect(merged.every((rows) => rows.length > 0)).toBe(true);
  }
  // The merge is one transaction: a play is stored before it or after it.
  expect(steps).toBe(1);
});
