import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { isNull } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';
import { courseBody, courseRun, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import { runMigration, undoDXModeMigration } from './test-support/migrations.ts';
import { createApp } from './app.ts';
import { rebuildCourseBestScores } from './courses/bests.ts';
import { openDatabase } from './db/client.ts';
import { bestScore, courseBestScore, courseScore, courseScoreResult, score, scoreResult } from './db/schema.ts';
import type { Env } from './env.ts';
import { rebuildBestScores } from './scores/bests.ts';

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 10, 1);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeEach(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterEach(async () => {
  await dispose();
});

/** Nine notes and one long note, of the `#LNMODE` given. */
const longNoteChart = (lnMode: 1 | 2 | 3 | 4) =>
  makeChart([`#LNMODE ${lnMode}`, '#00111:01010101', '#00211:01010101', '#00312:01', '#00351:0101']);

async function submit(
  cookie: string,
  chart: TestChart,
  hits: number,
  play: Partial<BeMusicReplay['play']> = {},
): Promise<{
  scoreId: string;
  results: Array<{ ruleset: string; noteCount: number; rank: number; outcome?: string }>;
}> {
  const replay = makeReplay(chart, { noteCount: 10, hits, play });
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return response.json();
}

/** The outcomes of a submission as `ruleset: [judgments, rank, outcome]`. */
const summary = (body: Awaited<ReturnType<typeof submit>>) =>
  Object.fromEntries(
    body.results.map(({ ruleset, noteCount, rank, outcome }) => [ruleset, [noteCount, rank, outcome]]),
  );

/** The database as it was before the migration: no legacy outcome, and bests folded from every result. */
async function undoOutcomes(): Promise<void> {
  const db = openDatabase(env.DB);
  await db.update(scoreResult).set({ outcome: null });
  await db.update(courseScoreResult).set({ outcome: null });
  await rebuildAll();
}

async function rebuildAll(): Promise<void> {
  const db = openDatabase(env.DB);
  for (const row of await db.select().from(score))
    await rebuildBestScores(db, row.userId, [row.chartFingerprint], clock);
  for (const row of await db.select().from(courseScore))
    await rebuildCourseBestScores(db, row.userId, [row.courseFingerprint], clock);
}

/** Runs the migration on the rows as it finds them, DX Mode's under the earlier id, and the one that renames those. */
async function migrate(): Promise<void> {
  await undoDXModeMigration(env.DB);
  await runMigration(env.DB, '0028_legacy_long_notes');
  await runMigration(env.DB, '0029_dx_mode');
}

/** Both best tables, without the time of the last write. */
async function bests() {
  const db = openDatabase(env.DB);
  const byKey = (a: unknown, b: unknown) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
  return {
    charts: (await db.select().from(bestScore)).map((row) => ({ ...row, updatedAt: undefined })).sort(byKey),
    courses: (await db.select().from(courseBestScore)).map((row) => ({ ...row, updatedAt: undefined })).sort(byKey),
  };
}

test('an old replay is ranked only under the rulesets that kept its long notes', async () => {
  const cookie = await signInAnonymously(fetchApp);
  expect(summary(await submit(cookie, longNoteChart(1), 9))).toEqual({
    lr2: [10, 1, undefined],
    beatoraja: [10, 1, undefined],
    dx: [11, 0, 'legacy-long-notes'],
  });
  expect(summary(await submit(cookie, longNoteChart(2), 9))).toEqual({
    lr2: [10, 0, 'legacy-long-notes'],
    beatoraja: [11, 1, undefined],
    dx: [11, 1, undefined],
  });
  expect(summary(await submit(cookie, longNoteChart(4), 9))).toEqual({
    lr2: [10, 0, 'legacy-long-notes'],
    beatoraja: [10, 1, undefined],
    dx: [11, 0, 'legacy-long-notes'],
  });
  // A replay with today's semantics counts the same judgments everywhere, and is ranked everywhere.
  expect(summary(await submit(cookie, longNoteChart(3), 9, { longNoteSemantics: 1 }))).toEqual({
    lr2: [11, 1, undefined],
    beatoraja: [11, 1, undefined],
    dx: [11, 1, undefined],
  });
});

test('the score page says which rulesets do not rank an old replay', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const page = async (play: Partial<BeMusicReplay['play']>) => {
    const { scoreId } = await submit(cookie, longNoteChart(1), 9, play);
    return (await fetchApp(`/scores/${scoreId}`)).text();
  };
  expect(await page({})).toContain('Some rulesets do not rank this play');
  expect(await page({ longNoteSemantics: 1 })).not.toContain('Some rulesets do not rank this play');
});

test('the note names the rulesets in the language of the page', async () => {
  const cookie = await signInAnonymously(fetchApp);
  // That-Which-Must-Not-Be-Named's rules changed an LN, and LR2's an HLN's ticks as well.
  for (const [lnMode, english, japanese] of [
    [1, 'Its score under DX Mode rules counts', '。DX Mode ルールでは現在の'],
    [4, 'Its score under LR2 and DX Mode rules counts', '。LR2・DX Mode ルールでは現在の'],
  ] as const) {
    const { scoreId } = await submit(cookie, longNoteChart(lnMode), 9);
    const page = async (language: string) =>
      (await fetchApp(`/scores/${scoreId}`, { headers: { cookie: `lb-lang=${language}` } })).text();
    expect(await page('en')).toContain(english);
    expect(await page('ja')).toContain(japanese);
  }
});

test('the migration marks the stored results a submission marks today, and rebuilds the bests they set', async () => {
  const [first, second] = [await signInAnonymously(fetchApp), await signInAnonymously(fetchApp)];
  const plain = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);
  for (const [cookie, offset] of [
    [first, 0],
    [second, 1],
  ] as const) {
    for (const chart of [plain, longNoteChart(1), longNoteChart(2), longNoteChart(3), longNoteChart(4)]) {
      // The best old play, then two of today's: the bests left are theirs, and the earlier keeps the tie.
      await submit(cookie, chart, 10 - offset);
      await submit(cookie, chart, 7 - offset, { longNoteSemantics: 1 });
      await submit(cookie, chart, 7 - offset, { longNoteSemantics: 1, gauge: 'HARD' });
    }
  }
  const db = openDatabase(env.DB);
  const marked = () =>
    db
      .select({ scoreId: scoreResult.scoreId, ruleset: scoreResult.ruleset, outcome: scoreResult.outcome })
      .from(scoreResult)
      .orderBy(scoreResult.scoreId, scoreResult.ruleset);
  const expectedMarks = await marked();
  const figures = await db.select({ ex: scoreResult.exScore, notes: scoreResult.noteCount }).from(scoreResult);
  await rebuildAll();
  const expected = await bests();

  await undoOutcomes();
  expect(await bests()).not.toEqual(expected);
  await migrate();

  expect(await marked()).toEqual(expectedMarks);
  expect(await bests()).toEqual(expected);
  expect(await db.select({ ex: scoreResult.exScore, notes: scoreResult.noteCount }).from(scoreResult)).toEqual(figures);
  // Applying it again changes nothing.
  await migrate();
  expect(await bests()).toEqual(expected);
});

test('orders LIGHT ASSIST EASY between ASSIST EASY and EASY when it rebuilds a lamp best', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const chart = longNoteChart(2);
  await submit(cookie, chart, 10);
  await submit(cookie, chart, 8, { longNoteSemantics: 1 });
  await submit(cookie, chart, 7, { longNoteSemantics: 1 });
  const db = openDatabase(env.DB);
  const [, easy, light] = await db.select({ id: score.id }).from(score).orderBy(score.createdAt);
  await env.DB.prepare('UPDATE `score_result` SET `clear_lamp` = 10 WHERE `score_id` = ?').bind(light!.id).run();
  await env.DB.prepare('UPDATE `score_result` SET `clear_lamp` = 3 WHERE `score_id` = ?').bind(easy!.id).run();
  await undoOutcomes();
  await migrate();
  const rows = (await db.select().from(bestScore)).filter((row) => row.ruleset === 'lr2');
  expect(rows).toMatchObject([{ bestLamp: 3, bestLampScoreId: easy!.id, playCount: 2 }]);
});

test('a play only LR2 judged is told by the chart’s long-note mode', async () => {
  const cookie = await signInAnonymously(fetchApp);
  // Only LR2 has the P-ATTACK gauge.
  for (const lnMode of [1, 2] as const) {
    await submit(cookie, longNoteChart(lnMode), 9, { gauge: 'P-ATTACK' });
    await submit(cookie, longNoteChart(lnMode), 8, { gauge: 'P-ATTACK', longNoteSemantics: 1 });
  }
  const db = openDatabase(env.DB);
  const read = () => db.select({ ruleset: scoreResult.ruleset, outcome: scoreResult.outcome }).from(scoreResult);
  const expected = await read();
  expect(expected.map((row) => row.ruleset)).toEqual(['lr2', 'lr2', 'lr2', 'lr2']);
  await undoOutcomes();
  await migrate();
  expect(await read()).toEqual(expected);
});

test('an old course run is stored unranked, and migrated, the same way', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const charts = [longNoteChart(1), longNoteChart(1)];
  const run = async (hits: readonly number[], play: Partial<BeMusicReplay['play']>) => {
    const log = courseRun(charts, hits, { play });
    const response = await submitCourse(fetchApp, cookie, courseBody(log, charts));
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()) as CourseOutcome;
  };
  const old = await run([10, 10], {});
  expect(old.results.map(({ ruleset, noteCount, rank, outcome }) => [ruleset, noteCount, rank, outcome])).toEqual([
    ['lr2', 20, 1, undefined],
    ['beatoraja', 20, 1, undefined],
    ['dx', 22, 0, 'legacy-long-notes'],
  ]);
  const today = await run([9, 9], { longNoteSemantics: 1 });
  expect(today.results.map(({ noteCount, outcome }) => [noteCount, outcome])).toEqual([
    [20, undefined],
    [20, undefined],
    [20, undefined],
  ]);
  const db = openDatabase(env.DB);
  const ranked = () =>
    db
      .select({ id: courseScoreResult.courseScoreId, ruleset: courseScoreResult.ruleset })
      .from(courseScoreResult)
      .where(isNull(courseScoreResult.outcome))
      .orderBy(courseScoreResult.courseScoreId, courseScoreResult.ruleset);
  const expectedRanked = await ranked();
  await rebuildAll();
  const expected = await bests();
  await undoOutcomes();
  await migrate();
  expect(await ranked()).toEqual(expectedRanked);
  expect(await bests()).toEqual(expected);
});
