import { createEmptyJSON } from '@be-music/chart-source';
import { parseBeatorajaCourseData } from '@be-music/player-engine/course';
import {
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
  createReplayRules,
} from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import type { LibraryChart, LibraryCourse } from '../library/entries.ts';
import { resolvePlayOptions } from '../play-options/choices.ts';
import {
  joinCourseStageHistories,
  playResultFromCourseRun,
  playResultFromNonstopRun,
  resolveCourseRunScore,
} from './course.ts';
import type { PlayResult } from './result.ts';

const MD5 = ['1', '2', '3'].map((digit) => digit.repeat(32));

function chart(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

function course(kind?: 'nonstop'): LibraryCourse {
  const definition = parseBeatorajaCourseData({ name: 'Dan', hash: MD5.map((md5) => ({ md5 })), constraint: [] })!;
  return {
    id: 'dan#0',
    definition: kind === undefined ? definition : { ...definition, kind },
    stages: ['a', 'b', 'c'].map((id) => ({ title: id, chart: chart(id) })),
    playable: true,
  };
}

describe('playResultFromCourseRun', () => {
  const result: ReplayCourseResult = {
    ruleset: 'lr2',
    judge: { pgreat: 36, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
    fast: 0,
    slow: 0,
    exScore: 72,
    noteCount: 36,
    missCount: 0,
    maxCombo: 36,
    djLevel: 'AAA',
    gauge: { type: 'GRADE', final: 100, cleared: true },
    stagesPlayed: 3,
    lamp: 'MAX',
    trophy: 'goldmedal',
    stages: [],
  };
  const courseLog = (ruleset: 'lr2' | 'beatoraja' = 'lr2', mode: 'manual' | 'auto' = 'manual'): BeMusicCourseReplay => {
    const replay = {
      play: {
        rules: createReplayRules(ruleset),
        mode,
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
      },
    } as unknown as BeMusicReplay;
    return { stages: [{ played: true, replay }] } as unknown as BeMusicCourseReplay;
  };

  test('marks a run whose stages played AUTO as an AUTO play, and leaves a manual run unmarked', () => {
    expect(playResultFromCourseRun(course(), result, courseLog('lr2', 'auto')).autoPlay).toBe(true);
    expect(playResultFromCourseRun(course(), result, courseLog('lr2'))).not.toHaveProperty('autoPlay');
    expect(playResultFromCourseRun(course(), result, undefined)).not.toHaveProperty('autoPlay');
  });

  test('shows an LR2 course on the stage results’ 200000 scale, with the stages’ play time, as a course run', () => {
    const data = playResultFromCourseRun(course(), result, courseLog(), undefined, { playSeconds: 241.5 });
    expect(data.score).toMatchObject({ exScore: 72, score: 200000, total: 36, perfect: 36 });
    expect(data.playSeconds).toBe(241.5);
    expect(data.run).toBe('course');
    expect(data.lamp).toBe('MAX');
    expect(data.judgeRuleset).toBe('lr2');
  });

  test('shows a practice run without manufacturing a replay, preserving its played ruleset', () => {
    const data = playResultFromCourseRun(course(), { ...result, ruleset: 'beatoraja/0' }, undefined, undefined, {
      practice: true,
    });
    expect(data).toMatchObject({ practice: true, judgeRuleset: 'beatoraja', run: 'course' });
    expect(data.replay).toBeUndefined();
    expect(data.score.score).toBe(result.exScore);
  });

  test('names the course in the song panel and carries the course view and the stages reached', () => {
    const data = playResultFromCourseRun(course(), result, courseLog());
    expect(data.chart).toMatchObject({ id: 'course:dan#0', title: 'Dan', subtitle: '3 / 3 STAGES · goldmedal' });
    expect(data.course).toMatchObject({ kind: 'expert', title: 'Dan' });
    expect(data.course?.stageIndex).toBeUndefined();
    expect(data.courseRun).toEqual({ stagesPlayed: 3, trophy: 'goldmedal', missCount: 0 });
  });

  test('states the lamp, the BP and the gauge the run ended on, whatever its notes would tell', () => {
    // 9 KEY: two empty POORs cut the combo of a run of nothing but PGREATs.
    const run = { ...result, lamp: 'NORMAL' as const, missCount: 2, fullCombo: false };
    const data = playResultFromCourseRun(course(), run, courseLog('beatoraja'), {
      gaugeHistory: [],
      scoreHistory: [],
      finalGauge: { current: 12, max: 100, border: 0, total: 300 },
    });
    expect(data).toMatchObject({ lamp: 'NORMAL', missCount: 2, gaugeBorder: 0 });
    // The run's own gauge, not the last stage's: it has no one TOTAL.
    expect(data.finalGauge).toEqual({ current: 100, max: 100, border: 0 });
    expect(data).not.toHaveProperty('gaugeTotal');
  });

  test('is assisted when a stage was, saves no score then, and tells the BATTLE mode it was played in', () => {
    const log = (...plays: object[]) =>
      ({
        stages: plays.map((play) => ({
          played: true,
          replay: {
            play: {
              rules: createReplayRules('lr2'),
              mode: 'manual',
              autoScratch: { p1: false, p2: false },
              gauge: { p1: 'GROOVE' },
              ...play,
            },
          },
        })),
      }) as unknown as BeMusicCourseReplay;
    const read = (...plays: object[]) => {
      const { assisted, savesScore, battleMode } = playResultFromCourseRun(course(), result, log(...plays));
      return [assisted, savesScore, battleMode];
    };
    expect(read({}, {})).toEqual([false, true, 'OFF']);
    expect(read({ autoScratch: { p1: true, p2: false } }, {})).toEqual([true, false, 'OFF']);
    expect(read({ battle: { mode: 'BATTLE-AS' } }, { battle: { mode: 'BATTLE-AS' } })[2]).toBe('BATTLE-AS');
    // A practice run keeps no log: its stages' results tell.
    const stage = { gaugeHistory: [], scoreHistory: [], assisted: true, battleMode: 'D-BATTLE' as const };
    const practice = playResultFromCourseRun(course(), result, undefined, stage, { practice: true });
    expect(practice).toMatchObject({ assisted: true, savesScore: false, battleMode: 'D-BATTLE' });
  });

  test('shows the song of the stage last played under the course’s name, when asked as beatoraja’s result is', () => {
    const played = course();
    const songs = ['a', 'b', 'c'].map((id) => ({
      ...chart(id),
      subtitle: `[${id}]`,
      genre: `genre ${id}`,
      artist: `artist ${id}`,
      playLevel: id === 'c' ? 12 : 5,
    }));
    const run = { ...played, stages: songs.map((song) => ({ title: song.title, chart: song })) };
    const shown = (stagesPlayed: number) =>
      playResultFromCourseRun(run, { ...result, stagesPlayed }, courseLog(), undefined, { lastStageSong: true }).chart;
    expect(shown(3)).toEqual({ ...songs[2], id: 'course:dan#0', title: 'Dan', totalNotes: 36 });
    // A run that ended on its second stage.
    expect(shown(2)).toMatchObject({ title: 'Dan', subtitle: '[b]', artist: 'artist b', chartPath: 'b.bms' });
    // A stage without a subtitle leaves it blank: the stages reached do not take its place.
    expect(playResultFromCourseRun(played, result, courseLog(), undefined, { lastStageSong: true }).chart).toEqual({
      ...chart('c'),
      id: 'course:dan#0',
      title: 'Dan',
      totalNotes: 36,
    });
  });

  test('carries the BP the run was summed with, the notes of the stages it never reached included', () => {
    const judge = { pgreat: 10, great: 0, good: 0, bad: 1, poor: 1, emptyPoor: 2 };
    const failed: ReplayCourseResult = { ...result, judge, exScore: 20, missCount: 28, stagesPlayed: 1 };
    expect(playResultFromCourseRun(course(), failed, courseLog()).courseRun?.missCount).toBe(28);
  });

  test("shows the POORs as a stage's result does: LR2's with the empty POORs, the engine's count beside them", () => {
    const judge = { ...result.judge, pgreat: 34, poor: 2, emptyPoor: 5 };
    const run = { ...result, judge };
    expect(playResultFromCourseRun(course(), run, courseLog())).toMatchObject({
      score: { poor: 7, emptyPoor: 5 },
      judgedPoor: 2,
    });
    const apart = playResultFromCourseRun(course(), run, courseLog('beatoraja'));
    expect(apart.score).toMatchObject({ poor: 2, emptyPoor: 5 });
    expect(apart).not.toHaveProperty('judgedPoor');
  });

  test('tells the mine POORs apart, which judge no note', () => {
    const judge = { ...result.judge, pgreat: 34, poor: 5 };
    expect(playResultFromCourseRun(course(), { ...result, judge, minePoor: 3 }, courseLog()).score).toMatchObject({
      poor: 5,
      minePoor: 3,
    });
    expect(playResultFromCourseRun(course(), result, courseLog()).score).not.toHaveProperty('minePoor');
  });

  test('keeps the run’s own count of the notes judged', () => {
    const score = playResultFromCourseRun(course(), { ...result, judgedNotes: 35 }, courseLog()).score;
    expect(score.judgedNotes).toBe(35);
    expect(playResultFromCourseRun(course(), result, courseLog()).score).not.toHaveProperty('judgedNotes');
  });

  test('keeps the EX score where the ruleset scores with it', () => {
    expect(playResultFromCourseRun(course(), result, courseLog('beatoraja')).score.score).toBe(72);
  });

  test('shows a plugout course on its 100000-point scale, whether or not a stage was played', () => {
    const plugout = { ...result, ruleset: 'plugout/0', judge: { ...result.judge, pgreat: 30, great: 6 } };
    const log = {
      stages: [
        {
          played: true,
          replay: {
            play: {
              autoScratch: { p1: false, p2: false },
              gauge: { p1: 'GROOVE' },
              mode: 'manual',
              rules: createReplayRules('plugout'),
            },
          },
        },
      ],
    };
    // 100000·30/36 + 50000·6/36, each term truncated.
    const expected = 83333 + 8333;
    expect(playResultFromCourseRun(course(), plugout, log as unknown as BeMusicCourseReplay).score.score).toBe(
      expected,
    );
    expect(playResultFromCourseRun(course(), plugout, undefined).score.score).toBe(expected);
  });

  test('keeps every stage graph for a joined course graph', () => {
    const stage = { gaugeHistory: [{ progress: 0, value: 100 }], scoreHistory: [] };
    const data = playResultFromCourseRun(course(), result, courseLog(), stage, { stageHistories: [stage, stage] });
    expect(data.courseRun?.stageHistories).toEqual([stage, stage]);
  });

  test('joins the timed judgments of the stages that kept them, with those stages’ notes', () => {
    const stage = (total: number, ...deltas: number[]) => ({
      gaugeHistory: [],
      scoreHistory: [],
      score: { total },
      judgeTimings: deltas.map((deltaMs) => ({ atMs: 0, deltaMs, judge: 'GREAT' as const })),
    });
    const givenUp = { gaugeHistory: [], scoreHistory: [] };
    const read = (stageHistories: Parameters<typeof playResultFromCourseRun>[4]) => {
      const { judgeTimings, courseRun } = playResultFromCourseRun(
        course(),
        result,
        courseLog(),
        stage(9, 9),
        stageHistories,
      );
      return [judgeTimings?.map(({ deltaMs }) => deltaMs), courseRun?.playedNotes];
    };
    expect(read({ stageHistories: [stage(10, 1, -2), stage(12, 3)] })).toEqual([[1, -2, 3], 22]);
    expect(read({ stageHistories: [stage(10, 1), givenUp] })).toEqual([[1], 10]);
    expect(read({ stageHistories: [givenUp] })).toEqual([undefined, undefined]);
    // The last stage's own judgments are not the run's.
    expect(read({})).toEqual([undefined, undefined]);
  });

  test('adds the early and late counts of the stages up, or leaves them out when a stage kept none', () => {
    const none = { early: 0, late: 0 };
    const counts = (early: number, late: number) => ({
      PERFECT: { early, late },
      GREAT: none,
      GOOD: none,
      BAD: none,
      POOR: { early: 0, late },
    });
    const graphs = { gaugeHistory: [], scoreHistory: [] };
    const first = { ...graphs, earlyLate: counts(3, 1) };
    const second = { ...graphs, earlyLate: counts(4, 5) };
    const read = (stageHistories: readonly (typeof graphs)[], history: typeof graphs = second) =>
      playResultFromCourseRun(course(), result, courseLog(), history, { stageHistories }).earlyLate;
    expect(read([first, second])).toEqual(counts(7, 6));
    expect(read([first])).toEqual(counts(3, 1));
    expect(read([first, graphs])).toBeUndefined();
    expect(read([])).toBeUndefined();
    // The last stage's own counts are not the run's.
    expect(playResultFromCourseRun(course(), result, courseLog(), second)).not.toHaveProperty('earlyLate');
  });

  test('reads a NONSTOP run off its course log alone, without the border of a gauge the log does not name', () => {
    const run = { ...result, gauge: { type: 'NORMAL', final: 95, cleared: true } };
    const data = playResultFromCourseRun(course('nonstop'), run, courseLog(), undefined, { fromReplay: true });
    expect(data).toMatchObject({ run: 'nonstop', fromReplay: true, lamp: 'MAX', chart: { title: 'Dan' } });
    expect(data.finalGauge).toEqual({ current: 95, max: 100 });
  });
});

describe('playResultFromNonstopRun', () => {
  const none = { early: 0, late: 0 };
  /** The result of the stitched play, with every fact a play may say of itself. */
  const play: PlayResult = {
    chart: chart('stitched'),
    score: {
      total: 36,
      perfect: 30,
      great: 4,
      good: 0,
      bad: 1,
      poor: 1,
      emptyPoor: 2,
      exScore: 64,
      score: 64,
      playedNoteCount: 36,
    },
    maxCombo: 20,
    missCount: 4,
    gauge: 95,
    gaugeType: 'NORMAL',
    finalGauge: { current: 114, max: 120, border: 85, total: 300 },
    gaugeBorder: 85,
    gaugeTotal: 300,
    cleared: true,
    lamp: 'NORMAL',
    playSeconds: 180,
    playLengthSeconds: 200,
    gaugeHistory: [{ progress: 1, value: 50 }],
    scoreHistory: [{ progress: 1, exScore: 64 }],
    judgeTimings: [{ atMs: 0, deltaMs: 4, judge: 'GREAT' }],
    earlyLate: {
      PERFECT: { early: 4, late: 5 },
      GREAT: none,
      GOOD: none,
      BAD: none,
      POOR: { early: 0, late: 5 },
    },
    scrollModifier: 'ADD',
    scrollModifierTimeline: [{ beat: 0, speed: 1.5 }],
    judgeRuleset: 'beatoraja',
    assisted: false,
    savesScore: true,
    battleMode: 'OFF',
    flipResult: true,
    fromReplay: true,
    playOptions: resolvePlayOptions({ hiSpeed: 3 }),
    target: { name: 'RANK AAA', exScore: 64 },
  };
  const run = {
    ruleset: 'beatoraja/0',
    judge: { pgreat: 30, great: 4, good: 0, bad: 1, poor: 1, emptyPoor: 2 },
    exScore: 64,
    noteCount: 36,
    missCount: 6,
    maxCombo: 20,
    gauge: { type: 'NORMAL', final: 95, cleared: true },
    stagesPlayed: 2,
    lamp: 'FAILED',
    trophy: 'bronzemedal',
    stages: [],
  } as unknown as ReplayCourseResult;

  test('says of the run what its stitched play said, but for what the course decides', () => {
    // Named one by one: a fact a play comes to say is kept without a line here.
    const decided = ['run', 'course', 'courseRun', 'chart', 'lamp', 'cleared', 'missCount'];
    const kept = playResultFromNonstopRun(course('nonstop'), play, run);
    const changed = Object.keys(kept).filter(
      (key) => !Object.is(kept[key as keyof PlayResult], play[key as keyof PlayResult]),
    );
    expect(new Set(changed)).toEqual(new Set(decided));
    expect(Object.keys(play).filter((key) => !(key in kept))).toEqual([]);
    expect(kept).toMatchObject({
      run: 'nonstop',
      course: { kind: 'nonstop', title: 'Dan' },
      courseRun: { stagesPlayed: 2, trophy: 'bronzemedal', missCount: 6, playedNotes: 36 },
      chart: { id: 'course:dan#0', title: 'Dan', subtitle: '2 / 3 STAGES · bronzemedal', totalNotes: 36 },
      lamp: 'FAILED',
      cleared: false,
      missCount: 6,
    });
  });

  test('reads a run without a course log, a practice’s, as its play', () => {
    const practiced = playResultFromNonstopRun(course('nonstop'), { ...play, practice: true }, undefined);
    const { run: kind, course: view, ...said } = practiced;
    expect([kind, view?.title]).toEqual(['nonstop', 'Dan']);
    expect(said).toEqual({ ...play, practice: true });
  });
});

test.each([
  ['lr2', { pgreat: 15, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 }, 200_000],
  ['plugout', { pgreat: 15, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 }, 100_000],
  ['beatoraja', { pgreat: 15, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 }, 30],
])('scores a perfect course run under %s', (ruleset, judge, expected) => {
  expect(resolveCourseRunScore({ judge, noteCount: 15, exScore: 30 }, ruleset)).toBe(expected);
});

describe('joinCourseStageHistories', () => {
  test('lays the stages side by side by length, the EX score running on, an unreached stage at gauge 0', () => {
    const joined = joinCourseStageHistories(
      [
        {
          gaugeHistory: [
            { progress: 0, value: 100 },
            { progress: 1, value: 60 },
          ],
          scoreHistory: [
            { progress: 0, exScore: 0 },
            { progress: 1, exScore: 30 },
          ],
        },
        {
          gaugeHistory: [
            { progress: 0, value: 60 },
            { progress: 1, value: 10 },
          ],
          scoreHistory: [
            { progress: 0, exScore: 0 },
            { progress: 1, exScore: 10 },
          ],
        },
      ],
      [2, 1, 1],
    );
    expect(joined.gaugeHistory).toEqual([
      { progress: 0, value: 100 },
      { progress: 0.5, value: 60 },
      { progress: 0.5, value: 60 },
      { progress: 0.75, value: 10 },
      { progress: 0.75, value: 0 },
      { progress: 1, value: 0 },
    ]);
    expect(joined.scoreHistory).toEqual([
      { progress: 0, exScore: 0 },
      { progress: 0.5, exScore: 30 },
      { progress: 0.5, exScore: 30 },
      { progress: 0.75, exScore: 40 },
      { progress: 0.75, exScore: 40 },
      { progress: 1, exScore: 40 },
    ]);
  });

  test('keeps the scroll modifier of the last stage played, whose chart the course result plots', () => {
    const stage = { gaugeHistory: [], scoreHistory: [] };
    const removed = { ...stage, scrollModifier: 'REMOVE' as const };
    const added = { ...stage, scrollModifier: 'ADD' as const, scrollModifierTimeline: [{ beat: 0, speed: 1.5 }] };
    expect(joinCourseStageHistories([removed, added], [1, 1, 1])).toMatchObject({
      scrollModifier: 'ADD',
      scrollModifierTimeline: added.scrollModifierTimeline,
    });
    const joined = joinCourseStageHistories([added, stage], [1, 1]);
    expect(joined).not.toHaveProperty('scrollModifier');
    expect(joined).not.toHaveProperty('scrollModifierTimeline');
  });

  test('shares the width evenly when no stage has a length', () => {
    const joined = joinCourseStageHistories([], [0, 0]);
    expect(joined.gaugeHistory.map((sample) => sample.progress)).toEqual([0, 0.5, 0.5, 1]);
  });
});
