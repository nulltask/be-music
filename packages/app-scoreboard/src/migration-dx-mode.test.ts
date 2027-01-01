import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { courseBody, courseRun, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import {
  EARLIER_ID,
  FIRST_ID,
  rowsUnderEarlierId,
  runMigration,
  undoDXModeMigration,
  undoFirstIdMigration,
} from './test-support/migrations.ts';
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
let clock = Date.UTC(2026, 11, 1);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeEach(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterEach(async () => {
  await dispose();
});

const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);
const DX_PLAY: Partial<BeMusicReplay['play']> = { rules: createReplayRules('dx'), gauge: { p1: 'dx:HARD' } };

/** Submits a play that hits `hits` of the chart's ten notes; its id. */
async function submit(cookie: string, hits: number, play: Partial<BeMusicReplay['play']> = DX_PLAY): Promise<string> {
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(makeReplay(chart, { noteCount: 10, hits, play }), chart.playDocument, chart.chartDocument),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return ((await response.json()) as { scoreId: string }).scoreId;
}

async function submitRun(cookie: string, hits: readonly number[]): Promise<string> {
  const charts = [chart, chart];
  const run = courseBody(courseRun(charts, hits, { play: DX_PLAY }), charts);
  const response = await submitCourse(fetchApp, cookie, run);
  expect(response.status, await response.clone().text()).toBe(201);
  return ((await response.json()) as CourseOutcome).courseScoreId;
}

/** Every row that names a ruleset, without the time of its last write. */
async function rows(): Promise<unknown> {
  const tables = ['score', 'score_result', 'best_score', 'course_score', 'course_score_result', 'course_best_score'];
  const dump: Record<string, string[]> = {};
  for (const table of [...tables, 'event']) {
    const { results } = await env.DB.prepare(`select * from ${table}`).all();
    dump[table] = results.map((row) => JSON.stringify({ ...row, updated_at: undefined })).sort();
  }
  return dump;
}

test('renames DX Mode in every row that names it, and nothing else', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const flipped = await submit(cookie, 9);
  await submit(cookie, 8, { rules: createReplayRules('lr2'), gauge: { p1: 'GROOVE' } });
  await submitRun(cookie, [10, 9]);
  await env.DB.batch([
    env.DB.prepare("update score set lane_option = 'DX:M-RAN / DX:RANDOM FLIP' where id = ?").bind(flipped),
    env.DB.prepare(
      `insert into event (id, owner_user_id, title, description, ruleset, starts_at, ends_at, created_at)
       select 'dx-event', user_id, 'E', '', 'dx', 1, 2, 1 from profile`,
    ),
  ]);
  const expected = await rows();
  expect(await rowsUnderEarlierId(env.DB)).toEqual([]);

  await undoDXModeMigration(env.DB);
  const before = await rowsUnderEarlierId(env.DB);
  expect(before.map((found) => found.split(' ')[0])).toEqual([
    'score.played_ruleset',
    'score.gauge',
    'score.lane_option',
    'score_result.ruleset',
    'score_result.ruleset_revision',
    'best_score.ruleset',
    'course_score.played_ruleset',
    'course_score.gauge',
    'course_score_result.ruleset',
    'course_score_result.ruleset_revision',
    'course_best_score.ruleset',
    'event.ruleset',
  ]);

  await runMigration(env.DB, '0029_dx_mode');
  expect(await rowsUnderEarlierId(env.DB)).toEqual([]);
  expect(await rows()).toEqual(expected);
  // A second run finds nothing to do.
  await runMigration(env.DB, '0029_dx_mode');
  expect(await rows()).toEqual(expected);
});

test('takes in what the earlier Worker stored between the migration and the deploy when it runs again', async () => {
  const [me, other] = [await signInAnonymously(fetchApp), await signInAnonymously(fetchApp)];
  await submit(me, 9);
  await submitRun(me, [9, 9]);
  const bestTables = ['best_score', 'course_best_score'] as const;
  const read = async (table: string) =>
    (await env.DB.prepare(`select * from ${table} where ruleset = 'dx'`).all()).results;
  const earlierBests = new Map<string, Record<string, unknown>[]>();
  for (const table of bestTables) earlierBests.set(table, await read(table));

  // One better play and one worse of a player with a best, and the first of a player without one.
  const inWindow = [await submit(me, 10), await submit(me, 6), await submit(other, 8)];
  const runsInWindow = [await submitRun(me, [10, 10]), await submitRun(other, [8, 10])];
  const expected = await rows();

  // The earlier Worker found no best under its id, so the bests it stored are those of the plays in the window alone.
  await env.DB.batch(bestTables.map((table) => env.DB.prepare(`delete from ${table} where ruleset = 'dx'`)));
  const hide = async (hidden: 0 | 1) => {
    const list = (ids: readonly string[]) => ids.map((id) => `'${id}'`).join();
    await env.DB.batch([
      env.DB.prepare(`update score set hidden = ${hidden} where id not in (${list(inWindow)})`),
      env.DB.prepare(`update course_score set hidden = ${hidden} where id not in (${list(runsInWindow)})`),
    ]);
  };
  await hide(1);
  await runMigration(env.DB, '0029_dx_mode');
  await hide(0);
  for (const id of [...inWindow, ...runsInWindow]) await undoDXModeMigration(env.DB, id);
  for (const table of bestTables) {
    await env.DB.prepare(`update ${table} set ruleset = '${EARLIER_ID}' where ruleset = 'dx'`).run();
    for (const row of earlierBests.get(table)!) {
      const columns = Object.keys(row);
      await env.DB.prepare(`insert into ${table} (${columns.join()}) values (${columns.map(() => '?').join()})`)
        .bind(...Object.values(row))
        .run();
    }
  }
  expect(await rows()).not.toEqual(expected);

  await runMigration(env.DB, '0029_dx_mode');
  expect(await rowsUnderEarlierId(env.DB)).toEqual([]);
  expect(await rows()).toEqual(expected);
});

test('renames the results of the first plays and folds them into the bests made since', async () => {
  const [me, other] = [await signInAnonymously(fetchApp), await signInAnonymously(fetchApp)];
  const lr2: Partial<BeMusicReplay['play']> = { rules: createReplayRules('lr2'), gauge: { p1: 'GROOVE' } };
  const first = [await submit(me, 9), await submit(me, 7, lr2), await submit(other, 8, lr2)];
  const firstBests = (await env.DB.prepare(`select * from best_score where ruleset = 'dx'`).all()).results;
  expect(firstBests).toHaveLength(2);
  // Only one of the two players plays the chart again, and does worse.
  await submit(me, 6, lr2);
  const expected = await rows();

  await undoFirstIdMigration(env.DB, first);
  await env.DB.batch([
    // The best of the later play alone, as the Scoreboard stored it while it did not see the first ones.
    env.DB.prepare(
      `update best_score set (best_ex, best_ex_score_id, play_count, played_here) =
         (select ex_score, score_id, 1, 0 from score_result where ruleset = 'dx')
       where ruleset = 'dx' and play_count = 3`,
    ),
    env.DB.prepare(`delete from best_score where ruleset = 'dx' and best_ex_score_id = ?`).bind(first[2]!),
    ...firstBests.map((row) =>
      env.DB.prepare(
        `insert into best_score (${Object.keys(row).join()}) values (${Object.keys(row)
          .map(() => '?')
          .join()})`,
      ).bind(...Object.values({ ...row, ruleset: FIRST_ID })),
    ),
  ]);
  expect(await rowsUnderEarlierId(env.DB, FIRST_ID)).toEqual([
    `score.played_ruleset ${FIRST_ID}`,
    `score_result.ruleset ${FIRST_ID}`,
    `score_result.ruleset_revision ${FIRST_ID}/0`,
    `best_score.ruleset ${FIRST_ID}`,
  ]);

  await runMigration(env.DB, '0037_dx_mode_first_id');
  expect(await rowsUnderEarlierId(env.DB, FIRST_ID)).toEqual([]);
  expect(await rows()).toEqual(expected);
  // A second run finds nothing to do.
  await runMigration(env.DB, '0037_dx_mode_first_id');
  expect(await rows()).toEqual(expected);
});
