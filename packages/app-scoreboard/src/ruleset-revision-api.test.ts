import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import { loadRecentCourseRuns } from './courses/runs.ts';
import { openDatabase } from './db/client.ts';
import type { Env } from './env.ts';
import { mergeAccount } from './merge-account.ts';
import { loadRecentScores } from './pages/data.ts';
import { recomputeBests } from './scoring/bests.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

// Results judged by an earlier revision of a ruleset, once the ruleset has another: they stay with their play, and are
// compared with none of the current one (docs/versioning.md section 3).

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 11, 30);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(() => dispose());

/** Presses every key a little later than the plays before did: a play with their inputs would be theirs. */
let submitted = 0;
function pressLater({ inputs }: BeMusicReplay): void {
  submitted += 1;
  for (const input of inputs) input.timeUs += submitted * 10;
}

interface Outcome {
  id: string;
  fingerprint: string;
  results: Array<{ ruleset: string; exScore: number; rank: number; players: number; improved: { exScore: boolean } }>;
}

const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);
function playBody(exScore: number): Uint8Array<ArrayBuffer> {
  const replay = makeReplay(chart, { noteCount: 10, hits: exScore / 2 });
  pressLater(replay);
  return submissionBody(replay, chart.playDocument, chart.chartDocument);
}
async function sendPlay(cookie: string, body: Uint8Array<ArrayBuffer>): Promise<Outcome> {
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body,
  });
  expect(response.ok).toBe(true);
  const { scoreId, chartFingerprint, results } = (await response.json()) as {
    scoreId: string;
    chartFingerprint: string;
    results: Outcome['results'];
  };
  return { id: scoreId, fingerprint: chartFingerprint, results };
}

const stages = [stageChart('12'), stageChart('13')];
const runBody = (exScore: number): Uint8Array<ArrayBuffer> =>
  courseBody(courseRun(stages, [10, exScore / 2 - 10], { tamper: pressLater }), stages);
async function sendRun(cookie: string, body: Uint8Array<ArrayBuffer>): Promise<Outcome> {
  const response = await submitCourse(fetchApp, cookie, body);
  expect(response.ok).toBe(true);
  const { courseScoreId, courseFingerprint, results } = (await response.json()) as CourseOutcome;
  return { id: courseScoreId, fingerprint: courseFingerprint, results };
}

interface Player {
  cookie: string;
  handle: string;
  userId: string;
}
async function signIn(): Promise<Player> {
  const cookie = await signInAnonymously(fetchApp);
  const { handle } = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
  const found = await env.DB.prepare('select user_id from profile where handle = ?')
    .bind(handle)
    .first<string>('user_id');
  return { cookie, handle, userId: found! };
}

describe.each([
  {
    kind: 'chart' as const,
    body: playBody,
    send: sendPlay,
    plays: 'score',
    path: 'scores',
    rankings: 'charts',
    recent: loadRecentScores,
    low: 10,
    high: 20,
  },
  {
    kind: 'course' as const,
    body: runBody,
    send: sendRun,
    plays: 'course_score',
    path: 'course-scores',
    rankings: 'courses',
    recent: loadRecentCourseRuns,
    low: 36,
    high: 40,
  },
])('a result of an earlier revision on a $kind', ({ kind, body, send, plays, path, rankings, recent, low, high }) => {
  /** Makes the LR2 result of `id` one of an earlier revision, and the bests what the raise's migration leaves. */
  async function age(player: Player, id: string): Promise<void> {
    await env.DB.prepare(
      `update ${plays}_result set ruleset_revision = 'lr2/earlier' where ${plays}_id = ? and ruleset = 'lr2'`,
    )
      .bind(id)
      .run();
    const db = openDatabase(env.DB);
    await db.batch(recomputeBests(db, kind, { userIds: [player.userId] }, 1));
  }
  const read = async <Answer = unknown>(player: Player, address: string): Promise<Answer> => {
    const response = await fetchApp(address, { headers: { cookie: player.cookie } });
    expect(response.status, address).toBe(200);
    return (await response.json()) as Answer;
  };
  const boardOf = (fingerprint: string) => `/api/v0/${rankings}/${encodeURIComponent(fingerprint)}/scoreboard`;
  const ranking = (player: Player, fingerprint: string) =>
    read<{ players: number; entries: Array<{ handle: string }> }>(
      player,
      `${boardOf(fingerprint)}?anonymous=1&ruleset=lr2`,
    );
  const best = (player: Player, fingerprint: string, ruleset: string) =>
    read(player, `${boardOf(fingerprint)}/me?ruleset=${ruleset}`);

  test('counts nowhere, stays with its play, and gives way to a later play', async () => {
    const [me, other] = [await signIn(), await signIn()];
    const sent = body(high);
    const earlier = await send(me.cookie, sent);
    const { fingerprint } = earlier;
    await send(other.cookie, body(low));
    const before = await ranking(me, fingerprint);
    await age(me, earlier.id);

    const ranked = await ranking(me, fingerprint);
    expect(ranked.players).toBe(before.players - 1);
    expect(ranked.entries.map(({ handle }) => handle)).not.toContain(me.handle);
    const mine = await fetchApp(`${boardOf(fingerprint)}/me?ruleset=lr2`, { headers: { cookie: me.cookie } });
    expect(mine.status).toBe(404);
    expect(
      await recent(openDatabase(env.DB), { limit: 5, ruleset: 'lr2', includeAnonymous: true, handle: me.handle }),
    ).toEqual([]);
    // Another ruleset of the same play has kept its revision.
    expect(await best(me, fingerprint, 'beatoraja')).toMatchObject({ exScoreId: earlier.id });

    const kept = await read<{ results: object[] }>(me, `/api/v0/${path}/${earlier.id}`);
    expect(kept.results).toContainEqual(
      expect.objectContaining({ ruleset: 'lr2', rulesetRevision: 'lr2/earlier', exScore: high }),
    );
    // Sent again, it is the same play, without a place.
    const again = await send(me.cookie, sent);
    expect(again.id).toBe(earlier.id);
    expect(again.results.find(({ ruleset }) => ruleset === 'lr2')).toMatchObject({
      exScore: high,
      rank: 0,
      players: 0,
    });

    const later = await send(me.cookie, body(low));
    expect(later.results.find(({ ruleset }) => ruleset === 'lr2')).toMatchObject({ improved: { exScore: true } });
    expect(await best(me, fingerprint, 'lr2')).toMatchObject({
      exScore: low,
      exScoreId: later.id,
      playCount: 1,
    });
  });

  test('moves with the guest who played it, and becomes no best of the account', async () => {
    const [guest, account] = [await signIn(), await signIn()];
    const earlier = await send(guest.cookie, body(high));
    await age(guest, earlier.id);
    const current = await send(account.cookie, body(low));

    await mergeAccount(openDatabase(env.DB), guest.userId, account.userId);
    const moved = await env.DB.prepare(`select user_id from ${plays} where id = ?`).bind(earlier.id).first('user_id');
    expect(moved).toBe(account.userId);
    expect(await best(account, current.fingerprint, 'lr2')).toMatchObject({
      exScore: low,
      exScoreId: current.id,
      playCount: 1,
    });
    expect(await best(account, current.fingerprint, 'beatoraja')).toMatchObject({ playCount: 2 });
  });
});
