import { parseChart } from '@be-music/chart-parser';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseBeatorajaCourseData } from '@be-music/player-engine/course';
import {
  computeCourseReplayFingerprint,
  createReplayRules,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
} from '@be-music/player-engine/replay';
import type { LibraryChart, LibraryCourse, PlayResult } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { CourseRunService } from '../services/courses.ts';
import type { ReplaySlotTarget } from '../services/replay-slots.ts';
import { PLAY_RULES, type Play } from './play-kind.ts';
import type { FinishedCourseRun, SettledPlay } from './play-settlement.ts';
import { settlementHarness } from './test-support.ts';

const FINGERPRINT = 'bmfp0:aaaa';
const CHART_SLOTS: ReplaySlotTarget = { kind: 'chart', id: FINGERPRINT };
const PREVIOUS = { lamp: 'EASY' as const, exScore: 12, maxCombo: 6, missCount: 4 };
const STORED = { lamp: 'HARD' as const, exScore: 16, maxCombo: 9, missCount: 1 };

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    playMode: 'single',
    title: id,
    difficulty: 4,
    bannerColor: 0,
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  } as unknown as LibraryChart;
}

/** A finished play's replay, by hand unless `play` says. */
function replayOf(play: Partial<BeMusicReplay['play']> = {}): BeMusicReplay {
  return {
    format: 'be-music-replay',
    version: '0.0.0',
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      chartFingerprint: FINGERPRINT,
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: {},
      notes: [],
    },
    inputs: [],
    play: {
      inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      ...play,
    },
    results: {
      native: {
        ruleset: 'be-music/native',
        judge: { pgreat: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
        noteCount: 10,
        gauge: { type: 'GROOVE', final: 90, cleared: true },
      },
    },
  } as unknown as BeMusicReplay;
}

function resultOf(replay: BeMusicReplay | undefined = replayOf(), options: Partial<PlayResult> = {}): PlayResult {
  return {
    chart: chartEntry('a'),
    judgeRuleset: 'lr2',
    score: { total: 10, perfect: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 18 },
    combo: 10,
    maxCombo: 10,
    gauge: 90,
    gaugeType: 'GROOVE',
    cleared: true,
    playSeconds: 30,
    gaugeHistory: [],
    scoreHistory: [],
    ...(replay !== undefined ? { replay } : {}),
    ...options,
  } as unknown as PlayResult;
}

function course(kind: 'grade' | 'nonstop' = 'grade', name = 'Dan'): LibraryCourse {
  const definition = parseBeatorajaCourseData({
    name,
    hash: [{ sha256: '0'.repeat(64) }, { sha256: '1'.repeat(64) }],
    constraint: ['grade'],
  })!;
  return {
    id: 'dan#0',
    definition: { ...definition, kind },
    stages: ['a', 'b'].map((id) => ({ title: id, chart: chartEntry(id) })),
    playable: true,
  } as unknown as LibraryCourse;
}

/** A run of `course()`, both stages played, cleared unless `lamp` says. */
function finishedRun(options: Partial<FinishedCourseRun> & { play?: Partial<BeMusicReplay['play']> } = {}) {
  const { play, ...run } = options;
  const native = {
    ruleset: 'be-music/native',
    lamp: 'NORMAL',
    exScore: 40,
    noteCount: 20,
    maxCombo: 20,
    missCount: 0,
    judge: { pgreat: 20, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
    gauge: { type: 'GRADE', final: 50, cleared: true },
    stagesPlayed: 2,
    stages: [],
  } as unknown as ReplayCourseResult;
  const log = {
    format: 'be-music-course-replay',
    version: '0.0.0',
    course: { name: 'Dan', kind: 'grade', constraints: ['grade'], trophies: [] },
    stages: [0, 1].map(() => ({ played: true, replay: replayOf({ course: { kind: 'grade' }, ...play } as never) })),
    results: { native },
  } as unknown as BeMusicCourseReplay;
  return {
    log,
    native,
    run: {
      course: course(),
      courseLog: { log, native },
      fromReplay: false,
      result: resultOf(undefined, { score: { total: 20 } as PlayResult['score'] }),
      nonstop: undefined,
      stages: [chartEntry('a'), chartEntry('b')],
      unkept: false,
      ...run,
    } satisfies FinishedCourseRun,
  };
}

type Harness = ReturnType<typeof settlementHarness>;

const SINGLE: Play = { kind: 'single' };
const STAGE = { kind: 'stage', courseStage: {} } as Play;

/** What the harness's Scoreboard sends a play by. */
const TERMS = { submit: true, rule: 'improved' };

/** Nothing was kept of a play: no record, no replay file and no Scoreboard entry. */
function expectNothingKept(h: Harness): void {
  expect(h.records.recordActivePlay).not.toHaveBeenCalled();
  expect(h.records.recordActiveCourseStage).not.toHaveBeenCalled();
  expect(h.records.recordCourseResult).not.toHaveBeenCalled();
  expect(h.records.recordDanRank).not.toHaveBeenCalled();
  expect(h.replayAutoSave.savePlay).not.toHaveBeenCalled();
  expect(h.replayAutoSave.saveCourse).not.toHaveBeenCalled();
  expect(h.scoreboard.maybeSubmit).not.toHaveBeenCalled();
  expect(h.scoreboard.maybeSubmitCourse).not.toHaveBeenCalled();
}

/** Each save into the replay history from here on: whose it is, and the slots it is put in at once. */
function savesOf(h: Harness): () => [ReplaySlotTarget, readonly number[]][] {
  const save = vi.spyOn(h.replaySlots.store, 'save');
  return () => save.mock.calls.map(([target, slots]) => [target, slots]);
}

describe('PlaySettlement.settlePlay', () => {
  test('counts and records the play as it is settled, and saves and sends it only when told to', () => {
    const h = settlementHarness();
    const data = resultOf();
    const settled = h.settlement.settlePlay(SINGLE, data);
    expect(h.testHook.recordReplay).toHaveBeenCalledExactlyOnceWith(data.replay);
    expect(h.records.countPlay).toHaveBeenCalledExactlyOnceWith(data, 'play');
    expect(h.records.recordActivePlay).toHaveBeenCalledOnce();
    expect(h.replayAutoSave.savePlay).not.toHaveBeenCalled();
    expect(h.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    expect(settled.ranking()).toBeUndefined();

    const sent = { state: 'loading', sinceMs: 1 } as const;
    h.scoreboard.maybeSubmit.mockReturnValue(() => sent);
    settled.send();
    expect(h.replayAutoSave.savePlay).toHaveBeenCalledExactlyOnceWith(data.replay);
    expect(h.scoreboard.maybeSubmit).toHaveBeenCalledExactlyOnceWith(TERMS, data.replay, data.chart, 18);
    expect(settled.ranking()).toBe(sent);
  });

  test('the facts of the chart are those from before the play was recorded', () => {
    const before = { siblings: [], readme: false, replayExists: false };
    const chartFacts = vi.fn(() => before);
    const h = settlementHarness({ chartFacts });
    h.records.recordActivePlay.mockImplementation(() => {
      expect(chartFacts).toHaveBeenCalledOnce();
      return undefined;
    });
    expect(h.settlement.settlePlay(SINGLE, resultOf()).chartFacts).toBe(before);
    expect(h.records.recordActivePlay).toHaveBeenCalledOnce();
  });

  test('is compared with the record it was merged into; a play that kept none, with the stored one', () => {
    const h = settlementHarness();
    h.records.peekPlayRecord.mockReturnValue(STORED);
    h.records.recordActivePlay.mockReturnValueOnce({ previous: PREVIOUS });
    expect(h.settlement.settlePlay(SINGLE, resultOf())).toMatchObject({ previousBest: PREVIOUS, firstPlay: false });
    h.records.recordActivePlay.mockReturnValueOnce({ previous: undefined });
    expect(h.settlement.settlePlay(SINGLE, resultOf())).toMatchObject({ previousBest: undefined, firstPlay: true });
    // The stored record holds the play by then.
    expect(h.records.peekPlayRecord).not.toHaveBeenCalled();
    expect(h.settlement.settlePlay(SINGLE, resultOf())).toMatchObject({ previousBest: STORED, firstPlay: undefined });
  });

  test('says whether it is the first play the player ever counted', () => {
    for (const [before, after, options, first] of [
      [0, 1, {}, true],
      [1, 2, {}, false],
      // A practice, AUTO or replay play is not counted.
      [0, 0, {}, false],
      [0, 1, { secondPlayer: {} as never }, false],
    ] as const) {
      const h = settlementHarness();
      h.records.playerTotals.plays = before;
      h.records.countPlay.mockImplementation(() => void (h.records.playerTotals.plays = after));
      expect(h.settlement.settlePlay(SINGLE, resultOf(replayOf(), options)).firstResult).toBe(first);
    }
  });

  test('a practice play keeps and sends nothing', () => {
    const h = settlementHarness();
    const saves = savesOf(h);
    const settled = h.settlement.settlePlay(SINGLE, resultOf(undefined, { practice: true }));
    settled.send();
    expectNothingKept(h);
    expect(saves()).toEqual([]);
  });

  test('two-player BATTLE keeps its replay, and no record or ranking', () => {
    const h = settlementHarness();
    const data = resultOf(replayOf(), { secondPlayer: {} as never });
    h.settlement.settlePlay(SINGLE, data).send();
    expect(h.records.recordActivePlay).not.toHaveBeenCalled();
    expect(h.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    expect(h.replayAutoSave.savePlay).toHaveBeenCalledExactlyOnceWith(data.replay);
  });

  test('a kept play goes to its chart’s history and the slots whose rule it meets; another to the history alone', async () => {
    const h = settlementHarness({ slotRules: ['score-update', 'never', 'never', 'never'] });
    const saves = savesOf(h);
    h.records.recordActivePlay.mockReturnValueOnce({ previous: PREVIOUS });
    const kept = h.settlement.settlePlay(SINGLE, resultOf());
    expect(saves()).toEqual([[CHART_SLOTS, [0]]]);
    await vi.waitFor(() => expect(kept.replaySlots?.states()).toEqual(['saved', 'none', 'none', 'none']));
    // It kept no record: the slots are not its to take.
    expect(h.settlement.settlePlay(SINGLE, resultOf()).replaySlots?.saveable).toBe(false);
    expect(saves().at(-1)).toEqual([CHART_SLOTS, []]);
  });

  test('an AUTO play and a replay played back show the slots of their chart and save into none', () => {
    for (const [play, data] of [
      [{ kind: 'auto' }, resultOf(replayOf({ mode: 'auto' }), { autoPlay: true })],
      [
        { kind: 'replay', replay: replayOf() },
        { ...resultOf(), replay: undefined, fromReplay: true },
      ],
    ] as [Play, PlayResult][]) {
      const h = settlementHarness({ slotRules: ['always', 'never', 'never', 'never'] });
      const saves = savesOf(h);
      const settled = h.settlement.settlePlay(play, data);
      expect(settled.replaySlots?.target).toEqual(CHART_SLOTS);
      expect(settled.replaySlots?.saveable).toBe(false);
      expect(saves()).toEqual([]);
    }
  });

  test('is sent by the terms it was started with, though the next play starts before its result is up', () => {
    const h = settlementHarness();
    const settled = h.settlement.settlePlay(SINGLE, resultOf());
    h.scoreboard.submitTerms = { submit: false, rule: 'always' };
    settled.send();
    expect(h.scoreboard.maybeSubmit.mock.calls[0]![0]).toEqual(TERMS);
  });

  test('does what the table says of its kind', () => {
    const replay = replayOf();
    for (const play of [SINGLE, { kind: 'auto' }, { kind: 'replay', replay }, STAGE] as Play[]) {
      const rules = PLAY_RULES[play.kind];
      const h = settlementHarness({ slotRules: ['always', 'never', 'never', 'never'] });
      const saves = savesOf(h);
      const settled = h.settlement.settlePlay(play, resultOf());
      settled.send();
      expect(h.records.countPlay.mock.calls.map(([, as]) => as)).toEqual(rules.totals === 'none' ? [] : [rules.totals]);
      expect(h.scoreboard.maybeSubmit).toHaveBeenCalledTimes(rules.sent === 'no' ? 0 : 1);
      expect(h.replayAutoSave.savePlay).toHaveBeenCalledTimes(rules.replayFile ? 1 : 0);
      expect(settled.replaySlots !== undefined).toBe(rules.replaySlots !== 'none');
      expect(saves()).toHaveLength(rules.replaySlots === 'saves' ? 1 : 0);
    }
  });
});

describe('PlaySettlement.settleStage', () => {
  function running() {
    return new CourseRunService().beginRun(course());
  }

  test('records the stage on its run and its chart, and saves and sends nothing on its own', () => {
    const h = settlementHarness({ slotRules: ['always', 'always', 'always', 'always'] });
    const saves = savesOf(h);
    h.records.recordActiveCourseStage.mockReturnValueOnce({ previous: PREVIOUS });
    const active = running();
    const data = resultOf();
    const settled: SettledPlay = h.settlement.settleStage(active, STAGE, data);
    settled.send();
    expect(active.run.stagesPlayed).toBe(1);
    expect(h.testHook.recordReplay).toHaveBeenCalledExactlyOnceWith(data.replay);
    expect(h.records.countPlay).toHaveBeenCalledExactlyOnceWith(data, 'course-stage');
    expect(settled).toMatchObject({ previousBest: PREVIOUS, replaySlots: undefined, firstResult: false });
    expect(settled.playerTotals).toBe(h.records.playerTotals);
    expect(h.records.recordActivePlay).not.toHaveBeenCalled();
    expect(h.replayAutoSave.savePlay).not.toHaveBeenCalled();
    expect(h.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    expect(saves()).toEqual([]);
  });

  test('a stage is compared with the target it paced against, as a play is', () => {
    const target = { name: 'RANK AAA', exScore: 16 };
    const h = settlementHarness();
    expect(h.settlement.settlePlay(SINGLE, resultOf(undefined, { target })).target).toBe(target);
    expect(h.settlement.settlePlay(SINGLE, resultOf()).target).toBeUndefined();
    expect(h.settlement.settleStage(running(), STAGE, resultOf(undefined, { target })).target).toBe(target);
  });

  test('a stage given up or practised is on the run and keeps no stage record', () => {
    for (const data of [
      resultOf(replayOf({ end: { reason: 'quit', timeUs: 1_000_000 } })),
      resultOf(undefined, {
        practice: true,
        stageOutcome: { judge: {}, gauge: { type: 'GRADE', final: 60, cleared: true } } as never,
      }),
    ]) {
      const h = settlementHarness();
      h.records.peekPlayRecord.mockReturnValue(STORED);
      const active = running();
      expect(h.settlement.settleStage(active, STAGE, data).previousBest).toBe(STORED);
      expect(active.run.stagesPlayed).toBe(1);
      expectNothingKept(h);
    }
  });

  test('a chart with a NOTES COPY is compared with no stored record: that is of the double-play chart', () => {
    const h = settlementHarness();
    h.records.peekPlayRecord.mockReturnValue(STORED);
    const copied = { ...chartEntry('a'), chart: parseChart('#OPTION 774:NOTES_COPY\n#00111:01', 'bms') };
    expect(
      h.settlement.settleStage(running(), STAGE, resultOf(replayOf(), { chart: copied })).previousBest,
    ).toBeUndefined();
  });
});

describe('PlaySettlement.settleCourseRun', () => {
  const slotsOf = (log: BeMusicCourseReplay): ReplaySlotTarget => ({
    kind: 'course',
    id: computeCourseReplayFingerprint(log)!,
  });

  test('keeps, saves and sends the run as one, with no single play’s record', async () => {
    const h = settlementHarness({ slotRules: ['score-update', 'never', 'never', 'never'] });
    const saves = savesOf(h);
    h.records.recordCourseResult.mockReturnValueOnce({ previous: PREVIOUS });
    const { log, run } = finishedRun();
    const settled = h.settlement.settleCourseRun(run);
    // Before its screen is even picked: `send` adds nothing.
    expect(h.replayAutoSave.saveCourse).toHaveBeenCalledExactlyOnceWith(log);
    expect(h.scoreboard.maybeSubmitCourse).toHaveBeenCalledExactlyOnceWith(log, run.stages);
    settled.send();
    expect(h.replayAutoSave.saveCourse).toHaveBeenCalledOnce();
    expect(h.scoreboard.maybeSubmitCourse).toHaveBeenCalledOnce();
    expect(h.records.countCourseRun).toHaveBeenCalledExactlyOnceWith(true);
    expect(h.records.recordCourseResult.mock.calls[0]![0]?.key).toMatch(/^lr2:course:grade:/);
    expect(h.records.recordActivePlay).not.toHaveBeenCalled();
    expect(settled.previousBest).toBe(PREVIOUS);
    expect(saves()).toEqual([[slotsOf(log), [0]]]);
    await vi.waitFor(() => expect(settled.replaySlots?.states()).toEqual(['saved', 'none', 'none', 'none']));
  });

  test('compares every kind of run with its record and the player’s target over its notes', () => {
    // The next rank above the record from before the run, over its 20 notes.
    const record = { ...STORED, exScore: 24 };
    const target = { name: 'NEXT RANK', exScore: 26 };
    const settledAs = (options: Partial<FinishedCourseRun> & { kept?: boolean }) => {
      const { kept, ...run } = options;
      const h = settlementHarness();
      Object.assign(h.playOptions.current, { scoreTarget: 'RANK_NEXT' });
      if (kept === true) h.records.recordCourseResult.mockReturnValueOnce({ previous: record });
      else h.records.peekCourseRecord.mockReturnValue(record);
      const { previousBest, target: shown } = h.settlement.settleCourseRun(finishedRun(run).run);
      return { previousBest, target: shown };
    };
    const nonstop = { kind: 'nonstop' as const, placement: 'intended' as const, play: resultOf() };
    for (const run of [
      { kept: true },
      { kept: true, course: course('nonstop'), nonstop },
      { fromReplay: true },
      { fromReplay: true, course: course('nonstop'), nonstop },
      { courseLog: undefined },
      { courseLog: undefined, course: course('nonstop'), nonstop },
    ])
      expect(settledAs(run)).toEqual({ previousBest: record, target });
    // A RANDOM MIX no bar lists has no record: the first of the ranks.
    expect(settledAs({ unkept: true })).toEqual({ previousBest: undefined, target: { ...target, exScore: 23 } });
  });

  test('a NONSTOP run counts as its one stitched play, under its placement', () => {
    const h = settlementHarness();
    h.records.peekCourseRecord.mockReturnValue(STORED);
    const play = resultOf(replayOf(), { cleared: false });
    const { run } = finishedRun({
      course: course('nonstop'),
      nonstop: { kind: 'nonstop', placement: 'intended', play },
    });
    expect(h.settlement.settleCourseRun(run).previousBest).toBe(STORED);
    expect(h.records.countPlay).toHaveBeenCalledExactlyOnceWith({ ...play, cleared: true }, 'play');
    expect(h.records.countCourseRun).not.toHaveBeenCalled();
    expect(h.records.peekCourseRecord).toHaveBeenCalledWith(run.course, 'lr2', 'intended');
  });

  test('a course replay played back shows the course’s slots and keeps nothing', () => {
    const h = settlementHarness({ slotRules: ['always', 'never', 'never', 'never'] });
    const saves = savesOf(h);
    h.records.peekCourseRecord.mockReturnValue(STORED);
    for (const nonstop of [
      undefined,
      { kind: 'replay-nonstop' as const, placement: 'lr2' as const, play: resultOf() },
    ]) {
      const { log, run } = finishedRun({ fromReplay: true, nonstop });
      const settled = h.settlement.settleCourseRun(run);
      settled.send();
      expect(settled.previousBest).toBe(STORED);
      expect(settled.replaySlots?.target).toEqual(slotsOf(log));
      expect(settled.replaySlots?.saveable).toBe(false);
    }
    expect(saves()).toEqual([]);
    expectNothingKept(h);
    expect(h.records.countPlay).not.toHaveBeenCalled();
    expect(h.records.countCourseRun).not.toHaveBeenCalled();
  });

  test('a practice run, which has no course log, is only compared with the stored record', () => {
    const h = settlementHarness();
    h.records.peekCourseRecord.mockReturnValue(STORED);
    const settled = h.settlement.settleCourseRun(finishedRun({ courseLog: undefined }).run);
    settled.send();
    expect(settled).toMatchObject({ previousBest: STORED, replaySlots: undefined });
    expectNothingKept(h);
    expect(h.records.countCourseRun).not.toHaveBeenCalled();
  });

  test('a RANDOM MIX no bar lists keeps its replay in the history, and no record', () => {
    const h = settlementHarness({ slotRules: ['always', 'never', 'never', 'never'] });
    const saves = savesOf(h);
    h.records.peekCourseRecord.mockReturnValue(STORED);
    const { log, run } = finishedRun({ unkept: true });
    const settled = h.settlement.settleCourseRun(run);
    expect(settled.previousBest).toBeUndefined();
    expect(h.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.records.recordDanRank).not.toHaveBeenCalled();
    expect(h.replayAutoSave.saveCourse).toHaveBeenCalledExactlyOnceWith(log);
    expect(saves()).toEqual([[slotsOf(log), []]]);
    expect(settled.replaySlots?.saveable).toBe(false);
  });

  test('an AUTO NONSTOP run is not counted', () => {
    const h = settlementHarness();
    const nonstop = { kind: 'auto-nonstop' as const, placement: 'lr2' as const, play: resultOf() };
    h.settlement.settleCourseRun(finishedRun({ course: course('nonstop'), nonstop, play: { mode: 'auto' } }).run);
    expect(h.records.countPlay).not.toHaveBeenCalled();
    expect(h.records.countCourseRun).not.toHaveBeenCalled();
  });

  test('an AUTO run is neither counted nor kept in the history', () => {
    const h = settlementHarness({ slotRules: ['always', 'never', 'never', 'never'] });
    const saves = savesOf(h);
    const { run } = finishedRun({ play: { mode: 'auto' } });
    h.settlement.settleCourseRun(run);
    expect(h.records.countCourseRun).not.toHaveBeenCalled();
    expect(h.records.recordCourseResult).not.toHaveBeenCalled();
    expect(saves()).toEqual([]);
  });
});
