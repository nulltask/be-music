import { createReplayRules } from '../replay/rules.ts';
import { computeChartFingerprint } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicReplay, ReplayRulesetResult } from '../replay/format.ts';
import { type CourseRunStageExtras, CourseRun, parseBeatorajaCourseData, resolveGivenUpPlaySeconds } from './index.ts';

const MD5 = ['1', '2', '3'].map((digit) => digit.repeat(32));

interface Stage {
  id: string;
  chart: BeMusicJSON;
  chartPath: string;
}

const stage = (id: string): Stage => ({ id, chart: createEmptyJSON('bms'), chartPath: `${id}.bms` });

function definition(constraint: string[] = ['MIRROR', 'GAUGE_LR2', 'NO_SPEED', 'HCN']) {
  return parseBeatorajaCourseData({ name: 'Dan', hash: MD5.map((md5) => ({ md5 })), constraint })!;
}

function run(constraint?: string[]): CourseRun<Stage, { playSeconds?: number; graph?: number[] }> {
  return new CourseRun(definition(constraint), ['a', 'b', 'c'].map(stage));
}

/** The end of a stage given up. */
const QUIT = { reason: 'quit', timeUs: 1_000_000 } as const;

function stageLog(native: Partial<ReplayRulesetResult>, play?: Partial<BeMusicReplay['play']>): BeMusicReplay {
  return {
    play: {
      mode: 'manual',
      rules: createReplayRules('lr2'),
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      end: { reason: 'complete' },
      ...play,
    },
    results: {
      native: {
        ruleset: 'be-music/native',
        judge: { pgreat: 10, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
        fast: 0,
        slow: 0,
        exScore: 20,
        noteCount: 10,
        maxCombo: 10,
        gauge: { type: 'GRADE', final: 90, cleared: true },
        course: { combo: 10, maxCombo: 10 },
        ...native,
      },
    },
  } as unknown as BeMusicReplay;
}

describe('CourseRun', () => {
  test('plans each stage with the course settings and the state the previous stage left', () => {
    const course = run();
    const first = course.nextStage()!;
    expect(first).toMatchObject({ index: 0, stageCount: 3, hiSpeedLocked: true });
    expect(first.course).toEqual({ kind: 'grade', gaugeSet: 'lr2' });
    expect(first.stage.id).toBe('a');
    // The HCN constraint applies to a chart that leaves its long-note mode undefined.
    expect(first.stage.chart.sourceFormat === 'bms' && first.stage.chart.metadata.lnMode).toBe(3);

    expect(
      course.recordStage(
        stageLog({ gauge: { type: 'GRADE', final: 71.5, cleared: true }, course: { combo: 4, maxCombo: 10 } }),
      ),
    ).toBe('next');
    const second = course.nextStage()!;
    expect(second.index).toBe(1);
    expect(second.course.carryIn).toEqual({ gauge: 71.5, combo: 4, maxCombo: 10 });
  });

  test('gives back the host’s own stage entries, each chart as the course plays it', () => {
    const plain = stage('a');
    const course = new CourseRun(definition([]), [plain]);
    // Nothing to apply: the entry itself.
    expect(course.stages[0]).toBe(plain);
    const constrained = run().stages;
    expect(constrained.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(constrained.every((entry) => entry.chart.sourceFormat === 'bms' && entry.chart.metadata.lnMode === 3)).toBe(
      true,
    );
  });

  test('an endless run goes on after every stage that did not fail, as the host appends stages', () => {
    const one = parseBeatorajaCourseData({ name: 'Mix', hash: [{ md5: MD5[0]! }], constraint: [] })!;
    const course = new CourseRun<Stage>(one, [stage('a')], { endless: true });
    expect(course.endless).toBe(true);
    expect(course.recordStage(stageLog({}))).toBe('next');
    // Nothing appended yet: no next stage to plan.
    expect(course.nextStage()).toBeUndefined();
    const two = { ...one, stages: [...one.stages, { md5: MD5[1]! }] };
    course.appendStage(two, stage('b'));
    expect(course.definition).toBe(two);
    expect(course.nextStage()).toMatchObject({ index: 1, stageCount: 2 });
    expect(course.recordStage(stageLog({ gauge: { type: 'GRADE', final: 0, cleared: false } }))).toBe('finished');
    expect(() => course.appendStage(two, stage('c'))).toThrow();
    expect(() => run().appendStage(two, stage('c'))).toThrow();
    expect(course.stages.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  test('carries the stage max combo when a stage has no course combo', () => {
    const course = run([]);
    course.recordStage(stageLog({ maxCombo: 7, course: undefined }));
    expect(course.nextStage()!.course.carryIn).toEqual({ gauge: 90, combo: 0, maxCombo: 7 });
  });

  test('records a stage given up with ESC and ends the run there, under a gauge whose rule does not go on', () => {
    const course = run([]);
    course.recordStage(stageLog({}));
    expect(
      course.giveUp(
        stageLog(
          { gauge: { type: 'CLASS', final: 70, cleared: true } },
          { end: QUIT, rules: createReplayRules('beatoraja') },
        ),
      ),
    ).toBe('finished');
    expect(course.finished).toBe(true);
    expect(course.stagesPlayed).toBe(2);
    expect(course.nextStage()).toBeUndefined();
    // Nothing more is recorded once the run is over.
    expect(course.recordStage(stageLog({}))).toBe('finished');
    expect(course.stagesPlayed).toBe(2);
  });

  test("goes on past a stage given up on LR2's course gauge while the gauge holds, as LR2 does", () => {
    const course = run([]);
    course.recordStage(stageLog({}));
    expect(course.giveUp(stageLog({ gauge: { type: 'GRADE', final: 70, cleared: true } }, { end: QUIT }))).toBe('next');
    expect(course.finished).toBe(false);
    // The next stage starts from the gauge the stage was given up at.
    expect(course.nextStage()?.course.carryIn?.gauge).toBe(70);
    // A gauge of LR2's source keeps the rule under another ruleset's judging (#1171).
    const qualified = run([]);
    expect(
      qualified.giveUp(
        stageLog(
          { gauge: { type: 'GRADE', source: 'lr2', final: 70, cleared: true } },
          { end: QUIT, rules: createReplayRules('beatoraja') },
        ),
      ),
    ).toBe('next');
  });

  test('fails the course of a live run that went on past a stage given up, as LR2 records it', () => {
    // A live stage's result is labelled `be-music/native`; its replay names the judge ruleset.
    const course = run([]);
    course.recordStage(stageLog({}));
    expect(course.giveUp(stageLog({}, { end: QUIT }))).toBe('next');
    course.recordStage(stageLog({}));
    const native = course.buildReplay().results!.native!;
    expect(native.ruleset).toBe('be-music/native');
    expect(native.lamp).toBe('FAILED');
    expect(native.gauge.cleared).toBe(false);
  });

  test("ends on a stage given up on LR2's course gauge below 2 %, with no GOOD or better, or as the last stage", () => {
    const low = run([]);
    expect(low.giveUp(stageLog({ gauge: { type: 'GRADE', final: 1.5, cleared: true } }, { end: QUIT }))).toBe(
      'finished',
    );
    const nothingHit = run([]);
    const missed = { pgreat: 0, great: 0, good: 0, bad: 3, poor: 4, emptyPoor: 0 };
    expect(nothingHit.giveUp(stageLog({ judge: missed }, { end: QUIT }))).toBe('finished');
    const last = run([]);
    last.recordStage(stageLog({}));
    last.recordStage(stageLog({}));
    expect(last.giveUp(stageLog({}, { end: QUIT }))).toBe('finished');
    expect(last.finished).toBe(true);
  });

  test('an endless run ends on a stage given up whatever its gauge, since ESC is how it stops', () => {
    const definition = { ...run().definition, stages: run().definition.stages.slice(0, 1) };
    const endless = new CourseRun(definition, [run().stages[0]!], { endless: true });
    expect(endless.goesOnAfterGivingUp(stageLog({}, { end: QUIT }))).toBe(false);
    expect(endless.giveUp(stageLog({}, { end: QUIT }))).toBe('finished');
  });

  test('ends on a failed stage and after the last stage', () => {
    const failing = run();
    expect(
      failing.recordStage(stageLog({ gauge: { type: 'GRADE', final: 0, cleared: false, failedMidPlay: true } })),
    ).toBe('finished');
    expect(failing.finished).toBe(true);
    expect(failing.nextStage()).toBeUndefined();

    const full = run([]);
    expect(full.recordStage(stageLog({}))).toBe('next');
    expect(full.recordStage(stageLog({}))).toBe('next');
    expect(full.recordStage(stageLog({}))).toBe('finished');
    expect(full.stagesPlayed).toBe(3);
    // A stage without a replay ends the run too.
    expect(run().recordStage(undefined)).toBe('finished');
  });

  test('tells whether the run goes on after a stage before it is recorded', () => {
    const course = run([]);
    expect(course.goesOnAfter(stageLog({}))).toBe(true);
    expect(course.goesOnAfter(stageLog({ gauge: { type: 'GRADE', final: 0, cleared: false } }))).toBe(false);
    expect(course.goesOnAfter(undefined)).toBe(false);
    // Asking records nothing.
    expect(course.stagesPlayed).toBe(0);
    course.recordStage(stageLog({}));
    course.recordStage(stageLog({}));
    // After the last stage the course result follows.
    expect(course.goesOnAfter(stageLog({}))).toBe(false);
  });

  test('plays a course replay back as its run went, whatever the gauge rule would answer', () => {
    const course = run([]);
    // A gauge at 0 ends a live run.
    const emptied = stageLog({ gauge: { type: 'GRADE', final: 0, cleared: false } });
    expect(run([]).recordStage(emptied)).toBe('finished');
    course.playBackStage({ index: 0, replay: emptied, goesOn: true }, { playSeconds: 60 });
    expect(course.finished).toBe(false);
    expect(course.nextStage()).toMatchObject({ index: 1, course: { carryIn: { gauge: 0, combo: 10 } } });
    // A stage left with ESC is played up to there, and did not clear.
    course.playBackStage({ index: 1, replay: stageLog({}, { end: QUIT }), goesOn: false }, { playSeconds: 60 });
    expect(course.finished).toBe(true);
    expect(course.nextStage()).toBeUndefined();
    expect(course.playSeconds).toBe(61);
    // Nothing more is recorded once the run is over.
    course.playBackStage({ index: 2, replay: stageLog({}), goesOn: false });
    expect(course.stagesPlayed).toBe(2);
    const { stages, results } = course.buildReplay();
    expect(stages.map((entry) => entry.played)).toEqual([true, true, false]);
    expect(results?.native?.gauge.cleared).toBe(false);
  });

  test('keeps what the host keeps of each played stage', () => {
    const course = run([]);
    const extras = { graph: [100, 80] };
    course.recordStage(stageLog({}), extras);
    course.giveUp(stageLog({}));
    expect(course.stageExtras).toEqual([extras, undefined]);
  });

  test('adds up the play time of the stages played, a given-up stage up to where it was left', () => {
    const course = run([]);
    course.recordStage(stageLog({}), { playSeconds: 92.5 });
    course.giveUp(stageLog({}, { end: { reason: 'quit', timeUs: 30_250_000 } }));
    expect(course.playSeconds).toBeCloseTo(122.75);
    expect(run([]).playSeconds).toBe(0);
  });

  test('builds the course replay with each unreached stage’s facts, hashes and chart fingerprint', () => {
    const course = run();
    course.recordStage(
      stageLog(
        { gauge: { type: 'GRADE', final: 0, cleared: false, failedMidPlay: true } },
        { course: { kind: 'grade' } },
      ),
    );
    const log = course.buildReplay({ createdAt: '2026-10-16T00:00:00.000Z', recorder: { name: 'test' } });
    expect(log).toMatchObject({
      createdAt: '2026-10-16T00:00:00.000Z',
      recorder: { name: 'test' },
      course: { name: 'Dan', kind: 'grade', constraints: ['grade_mirror', 'gauge_lr2', 'no_speed', 'hcn'] },
    });
    expect(log.stages[0]).toMatchObject({ played: true });
    // The unreached stages are read as the course plays them: the HCN constraint applied.
    const played = course.stages[1]!.chart;
    expect(log.stages.slice(1)).toMatchObject([
      {
        played: false,
        md5: MD5[1],
        chartFingerprint: computeChartFingerprint(played, { chartPath: 'b.bms' }),
        facts: { sourceFormat: 'bms', lnMode: 3 },
      },
      { played: false, md5: MD5[2], facts: { lnMode: 3 } },
    ]);
    expect(log.results?.native).toMatchObject({ stagesPlayed: 1, lamp: 'FAILED' });
  });

  test('marks a course whose runs must not be ranked', () => {
    const unreleased = { ...definition([]), release: false as const };
    expect(new CourseRun(unreleased, ['a', 'b', 'c'].map(stage)).buildReplay().course.release).toBe(false);
    expect(run([]).buildReplay().course).not.toHaveProperty('release');
  });

  test('applies the course’s stage play settings', () => {
    const picks = {
      random1P: 'RANDOM' as const,
      random2P: 'MIRROR' as const,
      dpFlip: true,
      gauge: 'EASY' as const,
      hiddenSudden1P: 'SUDDEN' as const,
      hiddenSudden2P: 'OFF' as const,
      autoScratch1P: true,
      autoScratch2P: false,
      tempo: 0.9,
    };
    expect(run(['MIRROR']).playSettings(picks)).toEqual({ ...picks, random1P: 'OFF', random2P: 'OFF', dpFlip: false });
  });

  test('refuses a course with a missing stage', () => {
    expect(() => new CourseRun(definition(), [stage('a'), undefined, stage('c')])).toThrow(
      'course "Dan" has no chart for stage 2',
    );
  });
});

describe('resolveGivenUpPlaySeconds', () => {
  test('counts a stage left after its chart settled up to its last note', () => {
    const settled = {
      play: {
        mode: 'manual' as const,
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' as const },
        end: { reason: 'complete' },
      },
      chart: {
        notes: [
          { channel: '11', type: 'normal' as const, timeUs: 1_000_000 },
          { channel: '12', type: 'long' as const, timeUs: 2_000_000, endTimeUs: 9_500_000 },
          { channel: '13', type: 'normal' as const, timeUs: 8_000_000 },
        ],
      },
    } as unknown as BeMusicReplay;
    expect(resolveGivenUpPlaySeconds(settled)).toBe(9.5);
    // A #CONDITIONAL branch may move the tail of a long note.
    const moved = structuredClone(settled);
    moved.chart.notes[1]!.playedEndTimeUs = 8_500_000;
    expect(resolveGivenUpPlaySeconds(moved)).toBe(8.5);
    // A complete play whose chart is not there says nothing.
    expect(resolveGivenUpPlaySeconds({ play: settled.play })).toBeUndefined();
    expect(resolveGivenUpPlaySeconds({ play: { ...settled.play, end: { reason: 'quit', timeUs: 3_000_000 } } })).toBe(
      3,
    );
  });

  test('counts the time played, not the chart time, of a stage played at another tempo', () => {
    const replay = { play: { tempo: 0.5, end: { reason: 'quit', timeUs: 3_000_000 } } } as unknown as BeMusicReplay;
    expect(resolveGivenUpPlaySeconds(replay)).toBe(6);
    // Up to 2 s at 0.5, then a second at 1.
    replay.play.tempoChanges = [{ timeUs: 2_000_000, tempo: 1 }];
    expect(resolveGivenUpPlaySeconds(replay)).toBe(5);
  });

  test('says nothing for a log without notes', () => {
    expect(resolveGivenUpPlaySeconds({})).toBeUndefined();
  });
});

describe('course practice', () => {
  test('continues without a replay, carries gauge and combo and forbids exporting a partial course replay', () => {
    const course = new CourseRun<Stage, CourseRunStageExtras>(definition([]), ['a', 'b', 'c'].map(stage));
    course.recordStage(stageLog({}));
    const outcome = stageLog({
      ruleset: 'beatoraja/0',
      gauge: { type: 'CLASS', final: 61, cleared: true },
      course: { combo: 3, maxCombo: 10 },
    }).results!.native!;
    expect(course.recordStage(undefined, { practice: true, stageOutcome: outcome, playSeconds: 12 })).toBe('next');
    expect(course.practice).toBe(true);
    expect(course.nextStage()?.course.carryIn).toEqual({ gauge: 61, combo: 3, maxCombo: 10 });
    expect(() => course.buildReplay()).toThrow('practice course');
    expect(course.recordStage(undefined, { practice: true, stageOutcome: outcome, playSeconds: 11 })).toBe('finished');
    expect(course.stagesPlayed).toBe(3);
    expect(course.playSeconds).toBe(23);
    expect(course.buildPracticeResult()).toMatchObject({
      ruleset: 'beatoraja',
      stagesPlayed: 3,
      exScore: 60,
      gauge: { final: 61, cleared: true },
    });
  });
  test('giving up a practice stage retains its outcome but fails the run without recording', () => {
    const course = new CourseRun<Stage, CourseRunStageExtras>(definition([]), ['a', 'b', 'c'].map(stage));
    const outcome = stageLog({}).results!.native!;
    course.giveUp(undefined, { practice: true, stageOutcome: outcome, playSeconds: 2 });
    expect(course.finished).toBe(true);
    expect(course.buildPracticeResult()).toMatchObject({ stagesPlayed: 1, gauge: { cleared: false }, lamp: 'FAILED' });
    expect(() => course.buildReplay()).toThrow('practice course');
  });
});

for (const [type, lamp] of [
  ['COURSE-EASY', 'EASY'],
  ['COURSE-HARD', 'HARD'],
  ['COURSE-DEATH', 'NORMAL'],
] as const) {
  test(`practice preserves the ${type} course lamp`, () => {
    const course = new CourseRun<Stage, CourseRunStageExtras>(definition([]), [stage('a')]);
    const outcome = stageLog({
      ruleset: 'lr2/0',
      maxCombo: 1,
      course: { combo: 0, maxCombo: 1 },
      gauge: { type, final: 60, cleared: true },
    }).results!.native!;
    course.recordStage(undefined, { practice: true, stageOutcome: outcome });
    expect(course.buildPracticeResult()?.lamp).toBe(lamp);
  });
}

test('an outcome supplied without a replay is always practice, even without an explicit flag', () => {
  const course = new CourseRun<Stage, CourseRunStageExtras>(definition([]), [stage('a')]);
  course.recordStage(undefined, { stageOutcome: stageLog({}).results!.native! });
  expect(course.practice).toBe(true);
  expect(() => course.buildReplay()).toThrow('practice course');
});

test('BEST CLEAR carries all three class gauges and does not alias a caller editing the next plan', () => {
  const course = run([]);
  const values = { CLASS: 70, EXCLASS: 40, EXHARDCLASS: 0 };
  const first = stageLog({ gauge: { type: 'EXCLASS', final: 40, cleared: true, values } });
  expect(course.recordStage(first)).toBe('next');
  const next = course.nextStage()!.course;
  expect(next.carryIn).toMatchObject({ gauge: 40, gauges: values });
  next.carryIn!.gauges!.CLASS = 1;
  expect(course.nextStage()!.course.carryIn!.gauges!.CLASS).toBe(70);
  expect(
    course.recordStage(
      stageLog({
        gauge: { type: 'CLASS', final: 25, cleared: true, values: { CLASS: 25, EXCLASS: 0, EXHARDCLASS: 0 } },
      }),
    ),
  ).toBe('next');
  expect(course.nextStage()!.course.carryIn!.gauges).toEqual({ CLASS: 25, EXCLASS: 0, EXHARDCLASS: 0 });
});

test('LR2 course stages stop below two, advance at two, and retain attack-gauge carry', () => {
  for (const type of ['P-ATTACK', 'G-ATTACK']) {
    const stopped = new CourseRun({ ...definition([]), kind: 'expert' }, ['a', 'b', 'c'].map(stage));
    expect(
      stopped.recordStage(
        stageLog({ gauge: { type, final: 1.99, cleared: true } }, { rules: createReplayRules('lr2') }),
      ),
    ).toBe('finished');
    const continuing = new CourseRun({ ...definition([]), kind: 'expert' }, ['a', 'b', 'c'].map(stage));
    expect(
      continuing.recordStage(
        stageLog({ gauge: { type, final: 2, cleared: true } }, { rules: createReplayRules('lr2') }),
      ),
    ).toBe('next');
    expect(continuing.nextStage()!.course.carryIn?.gauge).toBe(2);
  }
  expect(
    run([]).recordStage(
      stageLog({ gauge: { type: 'CLASS', final: 1, cleared: true } }, { rules: createReplayRules('beatoraja') }),
    ),
  ).toBe('next');
});

test('a practice G.ATTACK course retains HARD classification without manufacturing a replay', () => {
  const course = new CourseRun<Stage, CourseRunStageExtras>({ ...definition([]), kind: 'expert' }, [stage('a')]);
  const outcome = stageLog({
    ruleset: 'lr2/0',
    exScore: 0,
    judge: { pgreat: 0, great: 0, good: 9, bad: 1, poor: 0, emptyPoor: 0 },
    maxCombo: 9,
    course: { combo: 0, maxCombo: 9 },
    gauge: { type: 'G-ATTACK', final: 94, cleared: true },
  }).results!.native!;
  expect(course.recordStage(undefined, { stageOutcome: outcome, practice: true })).toBe('finished');
  expect(course.buildPracticeResult()).toMatchObject({ lamp: 'HARD', gauge: { type: 'G-ATTACK', cleared: true } });
  expect(() => course.buildReplay()).toThrow(/practice/);
});
