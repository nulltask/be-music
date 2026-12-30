import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import { runMigration } from './test-support/migrations.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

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

/** Every play presses its keys a little later than the last: one with the same inputs would be refused. */
let submitted = 0;

const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);
async function submitPlay(cookie: string, hits: number): Promise<string> {
  submitted += 1;
  const replay = makeReplay(chart, { noteCount: 10, hits });
  for (const input of replay.inputs) input.timeUs += submitted * 10;
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return ((await response.json()) as { scoreId: string }).scoreId;
}

const stages = [stageChart('12'), stageChart('13')];
async function submitRun(cookie: string, hits: number): Promise<string> {
  submitted += 1;
  const run = courseRun(stages, [10, hits], {
    tamper: ({ inputs }) => {
      for (const input of inputs) input.timeUs += submitted * 10;
    },
  });
  const response = await submitCourse(fetchApp, cookie, courseBody(run, stages));
  expect(response.status, await response.clone().text()).toBe(201);
  return ((await response.json()) as CourseOutcome).courseScoreId;
}

test.each([
  { plays: 'score', bests: 'best_score', submit: submitPlay, path: 'scores' },
  { plays: 'course_score', bests: 'course_best_score', submit: submitRun, path: 'course-scores' },
])('0032 repairs the rows of $bests that do not match the plays, and writes no other', async (kind) => {
  const { plays, bests, submit, path } = kind;
  type Row = Record<string, unknown>;
  /** The best rows of a player, in the order of their key. */
  const rowsOf = async (userId: string): Promise<Row[]> =>
    (
      await env.DB.prepare(`select * from ${bests} where user_id = ? order by ruleset, assisted`)
        .bind(userId)
        .all<Row>()
    ).results.map((row) => ({ ...row, updated_at: 1 }));
  /** The players some of whose best rows were written since `updated_at` was last cleared. */
  const written = async (): Promise<string[]> => {
    const select = `select distinct user_id from ${bests} where updated_at <> 1`;
    return (await env.DB.prepare(select).all<{ user_id: string }>()).results.map((row) => row.user_id).sort();
  };
  const hide = async (cookie: string, id: string) => {
    const response = await fetchApp(`/api/v0/${path}/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ hidden: true }),
    });
    expect(response.status).toBe(200);
  };
  const player = async () => {
    const cookie = await signInAnonymously(fetchApp);
    const first = await submit(cookie, 7);
    const { user_id: userId } = (await env.DB.prepare(`select user_id from ${plays} where id = ?`)
      .bind(first)
      .first<{ user_id: string }>())!;
    return { cookie, userId, first, bestsOfFirst: await rowsOf(userId) };
  };

  // Hiding the better play, or the only one, failed before the bests were rebuilt.
  const keptHidden = await player();
  const better = await submit(keptHidden.cookie, 9);
  const bestsWithHidden = await rowsOf(keptHidden.userId);
  await hide(keptHidden.cookie, better);
  const onlyHidden = await player();
  await hide(onlyHidden.cookie, onlyHidden.first);
  // The second play was lost from the bests, and so was another player's only one.
  const lostSecond = await player();
  await submit(lostSecond.cookie, 9);
  const lostOnly = await player();
  const right = await player();

  const wrong = [
    { ...keptHidden, stored: bestsWithHidden },
    { ...onlyHidden, stored: onlyHidden.bestsOfFirst },
    { ...lostSecond, stored: lostSecond.bestsOfFirst },
    { ...lostOnly, stored: [] },
  ];
  const expected = new Map<string, Row[]>();
  for (const { userId } of [...wrong, right]) expected.set(userId, await rowsOf(userId));
  expect(expected.get(onlyHidden.userId)).toEqual([]);

  for (const { userId, stored } of wrong) {
    expect(stored).not.toEqual(expected.get(userId));
    await env.DB.batch([
      env.DB.prepare(`delete from ${bests} where user_id = ?`).bind(userId),
      ...stored.map((row) =>
        env.DB.prepare(
          `insert into ${bests} (${Object.keys(row).join()}) values (${Object.keys(row)
            .map(() => '?')
            .join()})`,
        ).bind(...Object.values(row)),
      ),
    ]);
  }
  await env.DB.prepare(`update ${bests} set updated_at = 1`).run();

  await runMigration(env.DB, '0032_repair_personal_bests');
  for (const [userId, rows] of expected) expect(await rowsOf(userId)).toEqual(rows);
  expect(await written()).toEqual([keptHidden, lostSecond, lostOnly].map(({ userId }) => userId).sort());

  // A second run finds nothing to do.
  await env.DB.prepare(`update ${bests} set updated_at = 1`).run();
  await runMigration(env.DB, '0032_repair_personal_bests');
  expect(await written()).toEqual([]);
  for (const [userId, rows] of expected) expect(await rowsOf(userId)).toEqual(rows);
});
