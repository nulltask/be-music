import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import { BE_MUSIC_COURSE_REPLAY_FORMAT, simulateCourseReplay, type BeMusicCourseReplay } from './course.ts';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
} from './format.ts';
import { rulesetChartFactsFromReplay } from './rulesets.ts';
import {
  findCourseReplayNotSimulatedReason,
  definesGauge,
  findReplayNotSimulatedReason,
  rejudgeCourseReplay,
  rejudgeReplay,
  rejudgeReplayRulesets,
} from './rejudge.ts';
import { simulateReplay } from './simulate.ts';
import { DEFAULT_BEATORAJA_CUSTOM_JUDGE } from '../ruleset/custom-judge.ts';

/** Three notes on lane 11, at 1 s, 1.5 s and 2 s. */
const NOTES: ReplayNote[] = [0, 1, 2].map((id) => ({
  channel: '11',
  type: 'normal',
  timeUs: 1_000_000 + id * 500_000,
}));

function makeReplay(play: Partial<BeMusicReplay['play']> = {}, inputs: Array<ReplayInputEvent> = []): BeMusicReplay {
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: { rank: { value: 2, unit: 'index' } },
      notes: NOTES,
    },
    inputs: inputs,
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      ...play,
      inputSources: play.inputSources ?? [],
    },
  };
}

/**
 * A DEATH play under LR2 rules that ended on failure: the press 110 ms early is LR2's BAD, which empties DEATH at
 * 0.89 s, so nothing after it was recorded. The same press is a GOOD under beatoraja, whose HAZARD survives it.
 */
/** A plain log of the three notes, for the facts of a stage the run never reached. */
const NOTES_LOG = makeReplay({}, []);

const FAILED_EARLY = makeReplay({ gauge: { p1: 'DEATH' }, rules: createReplayRules('lr2'), endOnFailure: true }, [
  { timeUs: 890_000, action: 'down', channels: ['11'], source: 0 },
]);

describe('definesGauge', () => {
  test('a bare gauge is the ruleset’s own, a qualified one its source’s, and a course plays DEATH everywhere', () => {
    expect(definesGauge('lr2', 'EX-HARD', false)).toBe(false);
    expect(definesGauge('beatoraja', 'EX-HARD', false)).toBe(true);
    expect(definesGauge('beatoraja', 'DEATH-CORRECTED', false)).toBe(true);
    expect(definesGauge('lr2', 'beatoraja:EX-HARD', false)).toBe(true);
    expect(definesGauge('dx', 'DEATH', false)).toBe(false);
    expect(definesGauge('dx', 'DEATH', true)).toBe(true);
  });
});

describe('findReplayNotSimulatedReason', () => {
  test('a bare gauge the ruleset does not define is never mapped to a lookalike', () => {
    expect(findReplayNotSimulatedReason(makeReplay({ gauge: { p1: 'P-ATTACK' } }), 'beatoraja')).toBe('gauge');
    expect(findReplayNotSimulatedReason(makeReplay({ gauge: { p1: 'P-ATTACK' } }), 'lr2')).toBeUndefined();
    expect(
      findReplayNotSimulatedReason(
        makeReplay({ gauge: { p1: 'EX-HARD' }, rules: createReplayRules('beatoraja') }),
        'lr2',
      ),
    ).toBe('gauge');
    expect(findReplayNotSimulatedReason(makeReplay({ gauge: { p1: 'DEATH' } }), 'dx')).toBe('gauge');
    // A course stage plays the pick on the course gauges, which AC takes from beatoraja.
    expect(findReplayNotSimulatedReason(makeReplay({ gauge: { p1: 'DEATH' }, course: { kind: 'grade' } }), 'dx')).toBe(
      undefined,
    );
    // A bare DEATH recorded under That-Which-Must-Not-Be-Named before the engine refused it is reported under its own
    // ruleset too, not played as the EX-HARD it once was.
    expect(
      findReplayNotSimulatedReason(makeReplay({ gauge: { p1: 'DEATH' }, rules: createReplayRules('dx') }), 'dx'),
    ).toBe('gauge');
    // The second player's own gauge decides for that side.
    const couple = makeReplay({
      gauge: { p1: 'GROOVE', p2: 'G-ATTACK' },
      battle: { mode: 'TWO-PLAYER', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
    });
    expect(findReplayNotSimulatedReason(couple, 'beatoraja', 1)).toBeUndefined();
    expect(findReplayNotSimulatedReason(couple, 'beatoraja', 2)).toBe('gauge');
  });

  test('CUSTOM JUDGE has no reading outside beatoraja', () => {
    const customJudge = makeReplay({
      rules: createReplayRules('beatoraja'),
      customJudge: { ...DEFAULT_BEATORAJA_CUSTOM_JUDGE },
    });
    expect(findReplayNotSimulatedReason(customJudge, 'beatoraja')).toBeUndefined();
    expect(findReplayNotSimulatedReason(customJudge, 'lr2')).toBe('custom-judge');
  });

  test('gauge auto-shift is carried under every ruleset (#933)', () => {
    for (const gaugeAutoShift of ['CONTINUE', 'SURVIVAL_TO_GROOVE', 'BEST_CLEAR', 'SELECT_TO_UNDER'] as const) {
      const autoShift = makeReplay({ rules: createReplayRules('beatoraja'), gaugeAutoShift });
      for (const ruleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const)
        expect(findReplayNotSimulatedReason(autoShift, ruleset)).toBeUndefined();
    }
  });
});

describe('rejudgeReplay', () => {
  test('reports a ruleset that cannot read the replay as not simulated instead of throwing', () => {
    const replay = makeReplay({ gauge: { p1: 'P-ATTACK' } });
    expect(() => simulateReplay(replay, { ruleset: 'beatoraja' })).toThrow();
    expect(rejudgeReplay(replay, { ruleset: 'beatoraja' })).toEqual({ status: 'not-simulated', reason: 'gauge' });
    expect(rejudgeReplay(replay, { ruleset: 'lr2' }).status).toBe('simulated');
  });

  test("reads LR2's DEATH-CORRECTED as the DEATH of the rulesets that have one, as a play does", () => {
    for (const played of ['lr2', 'beatoraja', 'plugout'] as const) {
      const [corrected, death] = (['DEATH-CORRECTED', 'DEATH'] as const).map((p1) =>
        makeReplay({ gauge: { p1 }, rules: createReplayRules(played), endOnFailure: true }),
      );
      for (const ruleset of ['beatoraja', 'plugout'] as const) {
        const outcome = rejudgeReplay(corrected!, { ruleset });
        expect(outcome.status).not.toBe('not-simulated');
        expect(outcome).toEqual(rejudgeReplay(death!, { ruleset }));
      }
      expect(rejudgeReplay(corrected!, { ruleset: 'dx' })).toEqual({ status: 'not-simulated', reason: 'gauge' });
    }
  });

  test('does not guess where a play stopped on a gauge its own rules lack', () => {
    const edited = makeReplay({ gauge: { p1: 'DEATH' }, rules: createReplayRules('dx'), endOnFailure: true });
    for (const ruleset of ['dx', 'beatoraja'] as const)
      expect(rejudgeReplay(edited, { ruleset })).toEqual({ status: 'not-simulated', reason: 'gauge' });
    // Without a stop to find, the other ruleset reads the gauge as its own.
    const judgedToTheEnd = makeReplay({ gauge: { p1: 'DEATH' }, rules: createReplayRules('dx') });
    expect(rejudgeReplay(judgedToTheEnd, { ruleset: 'beatoraja' })).toMatchObject({
      status: 'simulated',
      result: { gauge: { type: 'HAZARD' } },
    });
  });

  test('judges a run that ended on failure only up to that point, and marks a survivor truncated', () => {
    const played = rejudgeReplay(FAILED_EARLY, { ruleset: 'lr2' });
    expect(played.status).toBe('simulated');
    if (played.status !== 'simulated') return;
    expect(played.result.gauge).toMatchObject({ failedMidPlay: true });
    const failures: number[] = [];
    simulateReplay(FAILED_EARLY, { ruleset: 'lr2', onFailure: (atUs) => failures.push(atUs) });
    expect(failures).toEqual([890_000]);

    const other = rejudgeReplay(FAILED_EARLY, { ruleset: 'beatoraja' });
    expect(other.status).toBe('truncated');
    if (other.status !== 'truncated') return;
    expect(other.stoppedAtUs).toBe(890_000);
    // The two notes after the stop are neither judged nor missed: no inputs are synthesized for them.
    expect(other.result.judge).toMatchObject({ good: 1, bad: 0, poor: 0 });
    // Without the cut, the unrecorded notes would have been missed and failed HAZARD.
    expect(simulateReplay(FAILED_EARLY, { ruleset: 'beatoraja' }).gauge.failedMidPlay).toBe(true);
  });

  test('a ruleset whose gauge fails by the same point is simulated in full', () => {
    // 120 ms early is a BAD under both, which empties both DEATH and HAZARD at once.
    const replay = makeReplay({ gauge: { p1: 'DEATH' }, rules: createReplayRules('lr2'), endOnFailure: true }, [
      { timeUs: 880_000, action: 'down', channels: ['11'], source: 0 },
    ]);
    const outcome = rejudgeReplay(replay, { ruleset: 'beatoraja' });
    expect(outcome.status).toBe('simulated');
    if (outcome.status === 'simulated') expect(outcome.result.gauge.failedMidPlay).toBe(true);
  });

  test('a run that ended on failure past an LR2 reversal is judged up to there, not up to the mirrored time', () => {
    // 0.21 s past the reversal is 1.79 s on the mirrored clock: 110 ms before the note on lane 11, a BAD as above.
    const replay = makeReplay({ gauge: { p1: 'DEATH' }, endOnFailure: true }, [
      { timeUs: 1_850_000, action: 'down', channels: ['12'], source: 0 },
      { timeUs: 2_210_000, action: 'down', channels: ['11'], source: 0 },
    ]);
    replay.chart.reversalTimeUs = 2_000_000;
    replay.chart.notes = [
      { channel: '12', type: 'normal', timeUs: 1_850_000 },
      { channel: '11', type: 'normal', timeUs: 1_900_000 },
    ];
    const other = rejudgeReplay(replay, { ruleset: 'beatoraja' });
    expect(other).toMatchObject({ status: 'truncated', stoppedAtUs: 2_210_000 });
    if (other.status === 'truncated') expect(other.result.judge).toMatchObject({ pgreat: 1, good: 1, poor: 0 });
  });

  test('a run that did not end on failure is never truncated', () => {
    const kept = { ...FAILED_EARLY, play: { ...FAILED_EARLY.play, endOnFailure: undefined } };
    expect(rejudgeReplay(kept, { ruleset: 'beatoraja' }).status).toBe('simulated');
    const givenUp: BeMusicReplay = {
      ...FAILED_EARLY,
      play: { ...FAILED_EARLY.play, end: { reason: 'quit', timeUs: 900_000 } },
    };
    expect(rejudgeReplay(givenUp, { ruleset: 'beatoraja' }).status).toBe('simulated');
  });

  test('rejudgeReplayRulesets keys each ruleset’s outcome', () => {
    const outcomes = rejudgeReplayRulesets(FAILED_EARLY, ['lr2', 'beatoraja', 'dx', 'plugout']);
    expect(Object.fromEntries(Object.entries(outcomes).map(([ruleset, outcome]) => [ruleset, outcome.status]))).toEqual(
      {
        lr2: 'simulated',
        beatoraja: 'truncated',
        dx: 'not-simulated',
        // DEATH reads as plugout's HAZARD, and 110 ms early is a BAD there too: it fails at the same point.
        plugout: 'simulated',
      },
    );
  });
});

describe('rejudgeCourseReplay', () => {
  function makeCourse(stage: BeMusicReplay): BeMusicCourseReplay {
    return {
      format: BE_MUSIC_COURSE_REPLAY_FORMAT,
      version: BE_MUSIC_REPLAY_VERSION,
      course: { name: 'Test', kind: 'expert', constraints: [], trophies: [] },
      stages: [
        { played: true, replay: stage },
        { played: false, facts: rulesetChartFactsFromReplay(stage) },
      ],
    };
  }

  test('a stage log the ruleset cannot read makes the run not simulated, naming the stage', () => {
    const stage = makeReplay({ gauge: { p1: 'P-ATTACK' }, course: { kind: 'expert' } }, []);
    expect(rejudgeCourseReplay(makeCourse(stage), { ruleset: 'beatoraja' })).toEqual({
      status: 'not-simulated',
      reason: 'gauge',
      stage: 0,
    });
    expect(rejudgeCourseReplay(makeCourse(stage), { ruleset: 'lr2' }).status).toBe('simulated');
    expect(findCourseReplayNotSimulatedReason(makeCourse(stage), 'beatoraja')).toEqual({ reason: 'gauge', stage: 0 });
    expect(findCourseReplayNotSimulatedReason(makeCourse(stage), 'lr2')).toBeUndefined();
  });

  test('a run the played ruleset ended at a failed stage is truncated where another gauge carries on', () => {
    const stage = { ...FAILED_EARLY, play: { ...FAILED_EARLY.play, course: { kind: 'expert' as const } } };
    const course = makeCourse(stage);
    expect(rejudgeCourseReplay(course, { ruleset: 'lr2' }).status).toBe('simulated');
    const other = rejudgeCourseReplay(course, { ruleset: 'beatoraja' });
    expect(other.status).toBe('truncated');
    if (other.status === 'truncated') expect(other.result.stages[0]!.judge).toMatchObject({ good: 1, poor: 0 });
  });

  describe('a stage given up with ESC (LR2 goes on past one, the class gauges end the run)', () => {
    /** A course stage that judges its first note PGREAT and is then given up, and one that plays every note. */
    function givenUpStage(play: Partial<BeMusicReplay['play']>): BeMusicReplay {
      return makeReplay({ course: { kind: 'expert' }, ...play, end: { reason: 'quit', timeUs: 1_200_000 } }, [
        { timeUs: 1_000_000, action: 'down', channels: ['11'], source: 0 },
        { timeUs: 1_050_000, action: 'up', channels: ['11'], source: 0 },
      ]);
    }
    function fullStage(play: Partial<BeMusicReplay['play']>): BeMusicReplay {
      return makeReplay(
        { course: { kind: 'expert' }, ...play },
        NOTES.flatMap((note) => [
          { timeUs: note.timeUs, action: 'down' as const, channels: ['11'], source: 0 },
          { timeUs: note.timeUs + 50_000, action: 'up' as const, channels: ['11'], source: 0 },
        ]),
      );
    }
    function courseOf(stages: Array<BeMusicReplay | undefined>, facts: BeMusicReplay): BeMusicCourseReplay {
      return {
        format: BE_MUSIC_COURSE_REPLAY_FORMAT,
        version: BE_MUSIC_REPLAY_VERSION,
        course: { name: 'Test', kind: 'expert', constraints: [], trophies: [] },
        stages: stages.map((stage) =>
          stage === undefined
            ? { played: false, facts: rulesetChartFactsFromReplay(facts) }
            : { played: true, replay: stage },
        ),
      };
    }

    test('a run the played ruleset ended on a stage given up is truncated where LR2 would have gone on', () => {
      const stage = givenUpStage({ rules: createReplayRules('beatoraja') });
      const course = courseOf([stage, undefined], stage);
      expect(rejudgeCourseReplay(course, { ruleset: 'beatoraja' }).status).toBe('simulated');
      expect(rejudgeCourseReplay(course, { ruleset: 'lr2' }).status).toBe('truncated');
      // That-Which-Must-Not-Be-Named's courses run on beatoraja's class gauges, which end the run there too.
      expect(rejudgeCourseReplay(course, { ruleset: 'dx' }).status).toBe('simulated');
    });

    test('a run LR2 went on with past a stage given up stops there under a class gauge, and is FAILED under LR2', () => {
      const course = courseOf(
        [givenUpStage({ rules: createReplayRules('lr2') }), fullStage({ rules: createReplayRules('lr2') })],
        NOTES_LOG,
      );
      const lr2 = simulateCourseReplay(course, { ruleset: 'lr2' });
      expect(lr2.stagesPlayed).toBe(2);
      expect(lr2.gauge.cleared).toBe(false);
      expect(lr2.lamp).toBe('FAILED');
      const beatoraja = rejudgeCourseReplay(course, { ruleset: 'beatoraja' });
      expect(beatoraja.status).toBe('simulated');
      if (beatoraja.status === 'simulated') expect(beatoraja.result.stagesPlayed).toBe(1);
    });

    test('a run that ends earlier here than where LR2 failed it is complete, whatever the stages after it did', () => {
      // LR2 went on past the stage given up and failed the next one; a class gauge ends the run at the first.
      const failed = makeReplay(
        { course: { kind: 'expert' }, gauge: { p1: 'DEATH' }, rules: createReplayRules('lr2'), endOnFailure: true },
        FAILED_EARLY.inputs,
      );
      const givenUp = givenUpStage({ rules: createReplayRules('lr2'), gauge: { p1: 'DEATH' } });
      for (const stages of [
        [givenUp, failed],
        [givenUp, failed, undefined],
      ]) {
        const course = courseOf(stages, NOTES_LOG);
        expect(simulateCourseReplay(course, { ruleset: 'lr2' }).stagesPlayed).toBe(2);
        const beatoraja = rejudgeCourseReplay(course, { ruleset: 'beatoraja' });
        expect(beatoraja).toMatchObject({ status: 'simulated', result: { stagesPlayed: 1, lamp: 'FAILED' } });
      }
    });

    test("LR2's course gauge keeps its rule under another ruleset's judging, and the course it goes on in is FAILED", () => {
      const play = { rules: createReplayRules('beatoraja'), gauge: { p1: 'lr2:GROOVE' as const } };
      const course = courseOf([givenUpStage(play), fullStage(play)], NOTES_LOG);
      const result = simulateCourseReplay(course, { ruleset: 'beatoraja' });
      expect(result.stagesPlayed).toBe(2);
      expect(result.gauge).toMatchObject({ source: 'lr2', cleared: false });
      expect(result.lamp).toBe('FAILED');
    });
  });
});
