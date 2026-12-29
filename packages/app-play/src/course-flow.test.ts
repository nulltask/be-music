import { createEmptyJSON } from '@be-music/chart-source';
import { parseBeatorajaCourseData } from '@be-music/player-engine/course';
import {
  type BeMusicReplay,
  type ReplayCourseResult,
  type CoursePlays,
  type StagedCourseReplay,
  type ReplayCourseStageEntry,
  type NonstopCourseReplay,
  type ReplayRules,
  createReplayRules,
} from '@be-music/player-engine/replay';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  activeCourseInfo,
  courseDecideSong,
  courseFromReplay,
  courseGoesOnAfter,
  courseReplayStageGivenUp,
  givenUpStageShowsResult,
  describeCourseReplayStage,
  matchCourseReplayCharts,
  recordCourseStage,
  courseStageHistories,
  describeNonstopPrepareFailure,
  describeRandomCourseDrawFailure,
  describeUnplayableCourse,
  planCourseStart,
  playAgainOverrides,
  resolveCourseBestRecordUpdate,
  resolveCourseDanRankUpdate,
  resolveGameplayExit,
  resolveGameplayRestart,
  resolveResultRetry,
  nextCourseStagePlay,
  startCourseRun,
} from './course-flow.ts';

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    subtitle: `${id} [ANOTHER]`,
    artist: 'artist',
    genre: 'genre',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

function course(overrides: Partial<LibraryCourse> = {}): LibraryCourse {
  const definition = parseBeatorajaCourseData({ name: 'Dan', hash: [{ md5: '1'.repeat(32) }], constraint: [] })!;
  return { id: 'dan#0', definition, stages: [{ title: 'a', chart: chartEntry('a') }], playable: true, ...overrides };
}

const RESULT: ReplayCourseResult = {
  ruleset: 'lr2',
  judge: { pgreat: 10, great: 2, good: 1, bad: 1, poor: 1, emptyPoor: 1 },
  fast: 0,
  slow: 0,
  exScore: 22,
  noteCount: 15,
  missCount: 3,
  maxCombo: 9,
  djLevel: 'B',
  gauge: { type: 'GROOVE', final: 80, cleared: true },
  lamp: 'NORMAL',
  stagesPlayed: 1,
} as ReplayCourseResult;

function courseLog(
  play: {
    mode?: 'auto' | 'manual';
    tempo?: number;
    rules?: ReplayRules;
  },
  second?: { rules?: ReplayRules },
): CoursePlays {
  const stage = (stagePlay: object) => ({
    played: true,
    replay: {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        ...stagePlay,
      },
    },
  });
  return {
    stages: second === undefined ? [stage(play)] : [stage(play), stage(second)],
  } as unknown as CoursePlays;
}

describe('planCourseStart', () => {
  test('a NEW COURSE bar starts making a course of its kind', () => {
    expect(planCourseStart(course({ newCourse: true }))).toEqual({ action: 'make', kind: 'expert' });
  });

  test('a RANDOM MIX bar draws a course of its kind', () => {
    expect(planCourseStart(course({ randomMix: true }))).toEqual({ action: 'random-mix', kind: 'expert' });
  });

  test('a course with a missing stage starts nothing, even a random or NONSTOP one', () => {
    expect(planCourseStart(course({ playable: false }))).toEqual({ action: 'unplayable' });
  });

  test('a course whose missing stages the Registry delivers loads them first', () => {
    const onRegistry = course({ playable: false, registryReleases: ['https://registry.test/m.json'] });
    expect(planCourseStart(onRegistry)).toEqual({ action: 'fetch' });
  });

  test('a random course is drawn first; NONSTOP is stitched; others play stage by stage', () => {
    const random = course({ random: {} as LibraryCourse['random'] });
    expect(planCourseStart(random)).toEqual({ action: 'draw' });
    const base = course();
    expect(planCourseStart({ ...base, definition: { ...base.definition, kind: 'nonstop' } })).toEqual({
      action: 'nonstop',
    });
    expect(planCourseStart({ ...base, definition: { ...base.definition, kind: 'grade' } })).toEqual({
      action: 'stages',
    });
  });
});

describe('courseDecideSong', () => {
  test('names the course and drops the first stage’s own subtitle, artist and genre', () => {
    const decided = courseDecideSong(course(), chartEntry('a'));
    expect(decided).toMatchObject({ id: 'a', title: 'Dan', chartPath: 'a.bms' });
    expect(decided).not.toHaveProperty('subtitle');
    expect(decided).not.toHaveProperty('artist');
    expect(decided).not.toHaveProperty('genre');
  });
});

describe('failure messages', () => {
  test('say how many stages of an unplayable course are missing', () => {
    const missingOne = course({ playable: false, stages: [{ title: 'a', chart: chartEntry('a') }, { title: 'x' }] });
    expect(describeUnplayableCourse(missingOne)).toBe('Dan: 1 stage is not in the collection');
    expect(describeUnplayableCourse(course({ playable: false, stages: [{ title: 'x' }, { title: 'y' }] }))).toBe(
      'Dan: 2 stages are not in the collection',
    );
  });

  test('say which stage of a random course could not be drawn, and why', () => {
    expect(describeRandomCourseDrawFailure('R', { ok: false, stage: 1, reason: 'no-candidates' })).toBe(
      'R: stage 2 matches no chart',
    );
    expect(
      describeRandomCourseDrawFailure('R', { ok: false, stage: 0, reason: 'invalid-filter', error: 'bad column' }),
    ).toBe('R: stage 1 has an invalid filter (bad column)');
  });

  test('say why a NONSTOP course could not be stitched', () => {
    expect(describeNonstopPrepareFailure('N', { reason: 'generic-layout-mismatch', stage: 1 })).toBe(
      'N: all NONSTOP stages must use the same generic keyboard layout (stage 2)',
    );
    expect(describeNonstopPrepareFailure('N', { reason: 'bmson', stage: 2 })).toBe(
      'N: cannot stitch the NONSTOP course: bmson (stage 3)',
    );
    expect(describeNonstopPrepareFailure('N', { reason: 'id-space' })).toBe(
      'N: cannot stitch the NONSTOP course: id-space',
    );
  });
});

describe('resolveCourseBestRecordUpdate', () => {
  test('keeps the run’s lamp, EX score, max combo and BP under the course key of its judge ruleset', () => {
    expect(resolveCourseBestRecordUpdate(courseLog({}), RESULT, 'course:k')).toEqual({
      key: 'lr2:course:k',
      play: {
        lamp: 'NORMAL',
        exScore: 22,
        maxCombo: 9,
        missCount: 3,
        judgments: { perfect: 10, great: 2, good: 1, bad: 1, poor: 1, emptyPoor: 1 },
        // LR2's money score of the run: 200000 / 15 notes for each PERFECT and so on.
        score: 150_000,
        // Cleared on the GROOVE gauge, without a lane arrangement or a lane cover.
        lr2ClearOptions: 0x10101,
      },
    });
    expect(
      resolveCourseBestRecordUpdate(courseLog({ rules: createReplayRules('beatoraja') }), RESULT, 'course:k')?.key,
    ).toBe('beatoraja:course:k');
  });

  test('keeps nothing for a run whose stages were judged under different rulesets', () => {
    const mixed = courseLog({ rules: createReplayRules('lr2') }, { rules: createReplayRules('dx') });
    expect(resolveCourseBestRecordUpdate(mixed, RESULT, 'course:k')).toBeUndefined();
  });

  test('keeps nothing for an auto-played run or one at another tempo', () => {
    expect(resolveCourseBestRecordUpdate(courseLog({ mode: 'auto' }), RESULT, 'course:k')).toBeUndefined();
    expect(resolveCourseBestRecordUpdate(courseLog({ tempo: 1.1 }), RESULT, 'course:k')).toBeUndefined();
  });
});

describe('resolveCourseDanRankUpdate', () => {
  const graded = (name: string): LibraryCourse => {
    const base = course();
    return { ...base, definition: { ...base.definition, kind: 'grade', name } };
  };

  // The stages' empty charts are 5-key charts.
  test('a cleared GRADE course named after a dan certifies it in its stages’ key mode, under its ruleset', () => {
    expect(resolveCourseDanRankUpdate(graded('七段'), courseLog({}), RESULT)).toEqual({ key: 'lr2:5', rank: 'dan-7' });
    expect(
      resolveCourseDanRankUpdate(graded('発狂初段'), courseLog({ rules: createReplayRules('beatoraja') }), RESULT),
    ).toEqual({
      key: 'beatoraja:5',
      rank: 'insane-1',
    });
    const declared = graded('皆伝');
    expect(
      resolveCourseDanRankUpdate(
        { ...declared, definition: { ...declared.definition, keyMode: 14 } },
        courseLog({}),
        RESULT,
      ),
    ).toEqual({ key: 'lr2:14', rank: 'kaiden' });
  });

  test('certifies nothing for a failed run, a course named after no dan, or a run that keeps no record', () => {
    expect(resolveCourseDanRankUpdate(graded('七段'), courseLog({}), { lamp: 'FAILED' })).toBeUndefined();
    expect(resolveCourseDanRankUpdate(graded('Dan'), courseLog({}), RESULT)).toBeUndefined();
    const expert = graded('七段');
    expect(
      resolveCourseDanRankUpdate(
        { ...expert, definition: { ...expert.definition, kind: 'expert' } },
        courseLog({}),
        RESULT,
      ),
    ).toBeUndefined();
    expect(resolveCourseDanRankUpdate(graded('七段'), courseLog({ mode: 'auto' }), RESULT)).toBeUndefined();
    expect(
      resolveCourseDanRankUpdate(graded('七段'), courseLog({}, { rules: createReplayRules('dx') }), RESULT),
    ).toBeUndefined();
  });

  test('certifies nothing when the key mode is unknown', () => {
    const missing = { ...graded('七段'), stages: [{ title: 'a' }] };
    expect(resolveCourseDanRankUpdate(missing, courseLog({}), RESULT)).toBeUndefined();
  });
});

describe('gameplay exits', () => {
  test('ESC gives a course up, shows a NONSTOP run’s result, and leaves a single chart for the select screen', () => {
    expect(resolveGameplayExit({ courseStage: true, nonstop: false })).toBe('give-up-course');
    expect(resolveGameplayExit({ courseStage: false, nonstop: true })).toBe('nonstop-result');
    expect(resolveGameplayExit({ courseStage: false, nonstop: false })).toBe('select');
  });

  test('F5 restitches a NONSTOP course, abandons a course stage and replays a single chart', () => {
    expect(resolveGameplayRestart({ courseStage: false, nonstop: true })).toBe('restitch');
    expect(resolveGameplayRestart({ courseStage: true, nonstop: false })).toBe('abandon-course');
    expect(resolveGameplayRestart({ courseStage: false, nonstop: false })).toBe('replay');
  });

  test('F5 plays a single chart again as it was played: AUTO stays AUTO and a replay stays a replay', () => {
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'auto',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    };
    expect(playAgainOverrides({ autoPlay: true })).toEqual({ autoPlay: true });
    expect(playAgainOverrides({ autoPlay: true, replay })).toEqual({ autoPlay: true, replay });
    expect(playAgainOverrides({ autoPlay: false, replay })).toEqual({ autoPlay: false, replay });
    // A live play stays live: no `replay` key at all, so the restarted play records again.
    const manual = playAgainOverrides({ autoPlay: false, replay: undefined });
    expect(manual).toEqual({ autoPlay: false });
    expect('replay' in manual).toBe(false);
  });
});

describe('resolveResultRetry', () => {
  const lastPlay = { chartId: 'a', play: 'last' };

  test('a NONSTOP result retries by stitching the course again', () => {
    const retry = () => {};
    expect(resolveResultRetry({ quickRetry: false, nonstopRetry: retry, chartId: 'n', lastPlay })).toEqual({
      kind: 'nonstop',
      retry,
    });
  });

  test('a single chart replays the last play only when it was this chart', () => {
    expect(resolveResultRetry({ quickRetry: true, chartId: 'a', lastPlay })).toEqual({ kind: 'replay', play: 'last' });
    expect(resolveResultRetry({ quickRetry: true, chartId: 'b', lastPlay })).toBeUndefined();
    expect(resolveResultRetry({ quickRetry: true, chartId: 'a' })).toBeUndefined();
  });

  test('a course stage or course result offers no retry', () => {
    expect(resolveResultRetry({ quickRetry: false, chartId: 'a', lastPlay })).toBeUndefined();
  });
});

describe('a running course', () => {
  const three = (): LibraryCourse => {
    const definition = parseBeatorajaCourseData({
      name: 'Dan',
      hash: ['1', '2', '3'].map((digit) => ({ md5: digit.repeat(32) })),
      constraint: ['HCN'],
    })!;
    return {
      id: 'dan#0',
      definition,
      stages: ['a', 'b', 'c'].map((id) => ({ title: id, chart: chartEntry(id) })),
      playable: true,
    };
  };
  const stageLog = (): BeMusicReplay =>
    ({
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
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
        },
      },
    }) as unknown as BeMusicReplay;

  test('plays the course bar’s songs, each stage named for the skins', () => {
    const active = startCourseRun(three());
    const first = nextCourseStagePlay(active)!;
    expect(first.stage.id).toBe('a');
    expect(first.stage.chart.sourceFormat === 'bms' && first.stage.chart.metadata.lnMode).toBe(3);
    expect(first.courseInfo).toMatchObject({ kind: 'expert', title: 'Dan', stageIndex: 0 });
    expect(activeCourseInfo(active).stageIndex).toBeUndefined();
    active.run.recordStage(stageLog());
    expect(activeCourseInfo(active)).toMatchObject({
      stageIndex: 0,
      stages: [{ title: 'a' }, { title: 'b' }, { title: 'c' }],
    });
    expect(nextCourseStagePlay(active)!.courseInfo.stageIndex).toBe(1);
  });

  test('refuses a course with a stage missing from the collection', () => {
    const missing = three();
    missing.stages = [missing.stages[0]!, { title: 'gone' }, missing.stages[2]!];
    expect(() => startCourseRun({ ...missing, playable: false })).toThrow('has no chart for stage 2');
  });

  test('keeps each played stage’s graphs, a stage given up with none', () => {
    const active = startCourseRun(three());
    const history = { gaugeHistory: [{ progress: 1, value: 80 }], scoreHistory: [{ progress: 1, exScore: 20 }] };
    active.run.recordStage(stageLog(), history);
    active.run.giveUp(stageLog());
    expect(courseStageHistories(active)).toEqual([history, { gaugeHistory: [], scoreHistory: [] }]);
  });
});

/** A course stage replay played on chart `sha256`, its gauge left at `final`, given up when `givenUp`. */
function stageReplay(sha256: string, final = 80, givenUp = false): BeMusicReplay {
  return {
    chart: { sha256, title: sha256.toUpperCase() },
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      end: givenUp ? { reason: 'quit', timeUs: 1 } : { reason: 'complete' },
    },
    results: {
      native: {
        ...RESULT,
        noteCount: 10,
        gauge: { type: 'GRADE', final, cleared: final >= 2 },
        course: { combo: 5, maxCombo: 9 },
      },
    },
  } as unknown as BeMusicReplay;
}

function replayLog(stages: ReplayCourseStageEntry[]): StagedCourseReplay {
  return {
    format: 'be-music-course-replay',
    version: '0.0.0',
    course: {
      name: 'Dan',
      kind: 'grade',
      constraints: ['grade_mirror'],
      trophies: [{ name: 'gold', missRate: 5, scoreRate: 80 }],
    },
    stages,
  };
}

describe('course replays as course runs', () => {
  test('courseFromReplay rebuilds the course from the log and the charts found', () => {
    const { stages: _stages, ...file } = replayLog([]);
    const log: NonstopCourseReplay = {
      ...file,
      course: { ...file.course, kind: 'nonstop' },
      nonstop: {
        connections: ['fade'],
        placement: 'lr2',
        stitch: 0,
        replay: { ...stageReplay('stitched'), inputs: [], chart: { notes: [] } } as unknown as BeMusicReplay,
        stages: [{ sha256: 'aa' }, { md5: 'bb' }].map((chart) => ({ chart, offsetUs: 0, windowStartUs: 0, rate: 1 })),
        noteStages: [],
      },
    };
    const rebuilt = courseFromReplay(log, [chartEntry('a'), chartEntry('b')]);
    expect(rebuilt.definition).toMatchObject({
      name: 'Dan',
      kind: 'nonstop',
      constraints: ['grade_mirror'],
      trophies: [{ name: 'gold', missRate: 5, scoreRate: 80 }],
      release: true,
      connections: ['fade'],
      stages: [
        { sha256: 'aa', title: 'a' },
        { md5: 'bb', title: 'b' },
      ],
    });
    expect(rebuilt.stages.map((stage) => stage.chart?.id)).toEqual(['a', 'b']);
    expect(rebuilt.playable).toBe(true);
    expect(courseFromReplay(log, [chartEntry('a'), undefined]).playable).toBe(false);
  });

  test('a run playing a course replay back plays each recorded stage replay, then ends where the run stopped', () => {
    const first = stageReplay('aa');
    const failed = stageReplay('bb', 0);
    const log = replayLog([
      { played: true, replay: first },
      { played: true, replay: failed },
      { played: false, md5: 'cc', facts: {} as never },
    ]);
    const active = startCourseRun(courseFromReplay(log, [chartEntry('a'), chartEntry('b'), chartEntry('c')]), log);
    const played = { gaugeHistory: [], scoreHistory: [] } as never;
    expect(nextCourseStagePlay(active)).toMatchObject({ index: 0, replay: first });
    expect(courseGoesOnAfter(active, played)).toBe(true);
    // The stage records its recorded replay, which a replay played back does not record again.
    recordCourseStage(active, played);
    expect(nextCourseStagePlay(active)).toMatchObject({ index: 1, replay: failed });
    expect(courseGoesOnAfter(active, played)).toBe(false);
    recordCourseStage(active, played);
    expect(active.run.finished).toBe(true);
    expect(nextCourseStagePlay(active)).toBeUndefined();
    expect(active.run.buildReplay().stages.map((stage) => stage.played)).toEqual([true, true, false]);
  });

  test('a course replay without its cached results plays back to where the run stopped, not to its first stage', () => {
    const bare = (sha256: string): BeMusicReplay =>
      ({
        ...stageReplay(sha256),
        chart: { sha256, sourceFormat: 'bms', laneMode: '7 KEY SP', lnMode: 1, judgeRank: {}, notes: [] },
        inputs: [],
        play: { ...stageReplay(sha256).play, inputSources: [] },
        results: undefined,
      }) as unknown as BeMusicReplay;
    const log = replayLog([
      { played: true, replay: bare('aa') },
      { played: true, replay: bare('bb') },
      { played: false, md5: 'cc', facts: {} as never },
    ]);
    const active = startCourseRun(courseFromReplay(log, [chartEntry('a'), chartEntry('b'), chartEntry('c')]), log);
    const played = { gaugeHistory: [], scoreHistory: [] } as never;
    for (const goesOn of [true, false]) {
      expect(courseGoesOnAfter(active, played)).toBe(goesOn);
      recordCourseStage(active, played);
      expect(active.run.finished).toBe(!goesOn);
    }
    expect(active.run.stagesPlayed).toBe(2);
  });

  test('a stage the recorded run gave up ends the playback there when the run ended there, as given up', () => {
    const log = replayLog([
      { played: true, replay: stageReplay('aa', 80, true) },
      { played: false, md5: 'bb', facts: {} as never },
    ]);
    const active = startCourseRun(courseFromReplay(log, [chartEntry('a'), chartEntry('b')]), log);
    // Under LR2's gauge the stage judged a GOOD or better, so its result shows as FAILED, as it did live.
    expect(courseReplayStageGivenUp(active)).toBe(false);
    recordCourseStage(active, { gaugeHistory: [], scoreHistory: [] } as never);
    // The recorded run has no next stage, so the playback has none either, whatever the gauge's rule would do now.
    expect(nextCourseStagePlay(active)).toBeUndefined();
    expect(courseReplayStageGivenUp(active)).toBe(false);
    expect(courseReplayStageGivenUp(undefined)).toBe(false);
  });

  test('a stage the recorded run gave up and went on after plays back as going on, as LR2 goes on', () => {
    const next = stageReplay('bb', 60);
    const log = replayLog([
      { played: true, replay: stageReplay('aa', 80, true) },
      { played: true, replay: next },
    ]);
    const active = startCourseRun(courseFromReplay(log, [chartEntry('a'), chartEntry('b')]), log);
    expect(courseReplayStageGivenUp(active)).toBe(false);
    recordCourseStage(active, { gaugeHistory: [], scoreHistory: [] } as never);
    expect(nextCourseStagePlay(active)).toMatchObject({ index: 1, replay: next });
  });

  test('a stage the recorded run gave up shows no stage result under a gauge that shows none', () => {
    const givenUp = stageReplay('aa', 80, true);
    const beatoraja = {
      ...givenUp,
      play: { ...givenUp.play, rules: createReplayRules('beatoraja') },
      results: { native: { ...givenUp.results!.native!, ruleset: 'beatoraja' } },
    } as BeMusicReplay;
    const log = replayLog([
      { played: true, replay: beatoraja },
      { played: false, md5: 'bb', facts: {} as never },
    ]);
    const active = startCourseRun(courseFromReplay(log, [chartEntry('a'), chartEntry('b')]), log);
    expect(courseReplayStageGivenUp(active)).toBe(true);
    expect(courseReplayStageGivenUp(undefined)).toBe(false);
  });

  test('givenUpStageShowsResult reads the stage replay, else its live outcome, by the course gauge rule', () => {
    const givenUp = stageReplay('aa', 80, true);
    expect(givenUpStageShowsResult(givenUp, undefined)).toBe(true);
    const noGood = { ...RESULT, judge: { ...RESULT.judge, pgreat: 0, great: 0, good: 0 } };
    expect(givenUpStageShowsResult(undefined, { stageOutcome: noGood } as never)).toBe(false);
    expect(givenUpStageShowsResult(undefined, { stageOutcome: RESULT } as never)).toBe(true);
    expect(givenUpStageShowsResult(undefined, { stageOutcome: { ...RESULT, ruleset: 'beatoraja' } } as never)).toBe(
      false,
    );
    expect(givenUpStageShowsResult(undefined, undefined)).toBe(false);
  });

  test('a live stage given up whose result shows is recorded as given up', () => {
    const course = courseFromReplay(
      replayLog([
        { played: true, replay: stageReplay('aa') },
        { played: true, replay: stageReplay('bb') },
      ]),
      [chartEntry('a'), chartEntry('b')],
    );
    const active = startCourseRun(course);
    recordCourseStage(active, { gaugeHistory: [], scoreHistory: [], replay: stageReplay('aa', 80, true) } as never);
    // LR2 goes on past a stage given up with the gauge held, and the stage does not clear.
    expect(nextCourseStagePlay(active)).toMatchObject({ index: 1 });
    expect(active.run.buildReplay().stages[0]).toMatchObject({ played: true });
    expect(active.run.buildReplay().results?.native?.lamp).toBe('FAILED');
  });

  test('matchCourseReplayCharts finds each stage by its hashes, and leaves a stage with no loaded chart missing', async () => {
    const log = replayLog([
      { played: true, replay: stageReplay('sha-b') },
      { played: false, md5: 'md5-a', facts: {} as never },
      { played: false, chartFingerprint: 'bmfp0:gone', facts: {} as never },
    ]);
    const asked: boolean[] = [];
    const matched = await matchCourseReplayCharts(log, [chartEntry('a'), chartEntry('b')], async (chart, fp) => {
      asked.push(fp);
      return { sha256: `sha-${chart.id}`, md5: `md5-${chart.id}`, ...(fp ? { chartFingerprint: 'bmfp0:x' } : {}) };
    });
    expect(matched.map((stage) => stage.chart?.id)).toEqual(['b', 'a', undefined]);
    // A stage named by its fingerprint alone has the charts fingerprinted.
    expect(asked).toEqual([true, true]);
    expect(
      matched.filter((stage) => stage.chart === undefined).map(({ stage }) => describeCourseReplayStage(stage)),
    ).toEqual(['Stage 3: bmfp0:gone']);
  });

  test('describeCourseReplayStage names a stage by its title and artist, else by its hash', () => {
    expect(describeCourseReplayStage({ index: 0, played: true, title: 'Song', artist: 'Someone', md5: 'x' })).toBe(
      'Stage 1: Song / Someone',
    );
    expect(describeCourseReplayStage({ index: 1, played: false, sha256: 'abc', md5: 'def' })).toBe('Stage 2: abc');
  });
});
