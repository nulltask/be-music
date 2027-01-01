/**
 * What the skin families show of the same result: every fact a result screen states, read through each family's own
 * resolvers, over plays the two result builders made. The families answer in ids, labels and scales of their own, so a
 * fact worked out twice drifts apart unseen; here each play says its facts once, and a family that shows another value
 * fails unless {@link EXCEPTIONS} names the difference and its reason.
 */

import { createEmptyJSON } from '@be-music/chart-source';
import { parseBeatorajaCourseData, type CourseDefinition } from '@be-music/player-engine/course';
import type { BestRecord } from '@be-music/player-engine/records';
import {
  createReplayRules,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
} from '@be-music/player-engine/replay';
import type { PlayerGaugeSummary } from '@be-music/player-engine/signals';
import { compareClearLamps, type ClearLamp, type RulesetId } from '@be-music/player-engine/ruleset';
import {
  createPlayState,
  playResultFromCourseRun,
  playResultFromNonstopRun,
  playResultFromPlayState,
  playResultRun,
  reducePlayState,
  type LibraryChart,
  type LibraryCourse,
  type PlayResult,
  type PlayResultFacts,
} from '@be-music/player-scene-model';
import { resolveBeatorajaResultGraphValue, resolveBeatorajaResultNumber } from '@be-music/skin-beatoraja/scene';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP } from '@be-music/skin-lr2/ids';
import type { LR2ResultState } from '@be-music/skin-lr2/state';
import { describe, expect, it } from 'vite-plus/test';
import { drawResult } from '../skins/plain/result.ts';
import { readBeatorajaResult } from './beatoraja/result-view.ts';
import { ResultIds } from './lr2/dialect-state.ts';
import { readLR2Result } from './lr2/result-view.ts';
import { LR2FrameRate } from './lr2/scene-inputs.ts';
import type { ResultFrame } from './types.ts';

/** What a result says of its play, whatever draws it. */
interface Facts {
  readonly lamp: ClearLamp;
  readonly cleared: boolean;
  readonly exScore: number;
  readonly maxCombo: number;
  readonly perfect: number;
  readonly great: number;
  readonly good: number;
  readonly bad: number;
  /** The notes missed, without the empty POORs. */
  readonly poor: number;
  /** BAD, POOR and empty POOR, with the notes never judged. */
  readonly missCount: number;
  /** The final gauge in percent. */
  readonly gauge: number;
  /** The play was assisted, which a screen says. */
  readonly assisted: boolean;
  /** The play's score may better the record. */
  readonly savesScore: boolean;
  /** The target's EX score. */
  readonly target: number | undefined;
  /** The record from before the play. */
  readonly recordEXScore: number | undefined;
  readonly recordMaxCombo: number | undefined;
  readonly recordMissCount: number | undefined;
  /** How full the score graph's bars of the target and of the record stand: their EX score over the highest one. */
  readonly targetBar: number;
  readonly recordBar: number;
}
type Fact = keyof Facts;
const FACTS = Object.keys({
  lamp: 0,
  cleared: 0,
  exScore: 0,
  maxCombo: 0,
  perfect: 0,
  great: 0,
  good: 0,
  bad: 0,
  poor: 0,
  missCount: 0,
  gauge: 0,
  assisted: 0,
  savesScore: 0,
  target: 0,
  recordEXScore: 0,
  recordMaxCombo: 0,
  recordMissCount: 0,
  targetBar: 0,
  recordBar: 0,
} satisfies Record<Fact, 0>) as Fact[];

/** What a family shows: the lamp in its own words, and nothing (`undefined`) for a fact it has no place for. */
type Shown = { readonly [F in Fact]: (F extends 'lamp' ? string : Facts[F]) | undefined };

type Family = 'built-in' | 'lr2' | 'beatoraja' | 'beatoraja-csv';
const FAMILIES: readonly Family[] = ['built-in', 'lr2', 'beatoraja', 'beatoraja-csv'];

interface Play {
  readonly name: string;
  readonly result: PlayResult;
  readonly record?: BestRecord;
  readonly says: Facts;
}

// How each family shows a result.

/** The texts the plain built-in skin draws, in order. */
function drawnTexts(result: PlayResult): string[] {
  const texts: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key) =>
      key === 'fillText'
        ? (text: string) => texts.push(text)
        : key === 'measureText'
          ? () => ({ width: 1 })
          : (target[key as string] ?? (() => undefined)),
  }) as unknown as CanvasRenderingContext2D;
  drawResult(
    { context, width: 1280, height: 720 } as Parameters<typeof drawResult>[0],
    { result, nowMs: 0, shownMs: 0, rankLabel: '', ratePercent: 0 } as Parameters<typeof drawResult>[1],
  );
  return texts;
}

function showBuiltIn({ result }: Play): Shown {
  const texts = drawnTexts(result);
  const after = (label: string): number => Number.parseInt(texts[texts.indexOf(label) + 1]!, 10);
  return {
    lamp: texts.find((text) => ['PERFECT', 'FULL COMBO', 'CLEAR'].includes(text)) ?? 'FAILED',
    cleared: texts.some((text) => text === 'STAGE CLEAR' || text === 'COURSE CLEAR'),
    exScore: after('EX SCORE'),
    maxCombo: after('MAX COMBO'),
    perfect: after('PGREAT'),
    great: after('GREAT'),
    good: after('GOOD'),
    bad: after('BAD'),
    poor: after('POOR'),
    missCount: undefined,
    gauge: after('GAUGE'),
    assisted: texts.includes('ASSIST'),
    savesScore: undefined,
    target: undefined,
    recordEXScore: undefined,
    recordMaxCombo: undefined,
    recordMissCount: undefined,
    targetBar: undefined,
    recordBar: undefined,
  };
}

/** The result as the host hands it over, on every family alike: a course run has a record, and no chart to have facts of. */
const frameOf = ({ result, record }: Play): ResultFrame =>
  ({
    clock: { nowMs: 0, enteredAtMs: 0 },
    result,
    ...(record !== undefined ? { previousBest: record } : {}),
    ...(record !== undefined && !isCourseRun(result) ? { chartFacts: { record } } : {}),
  }) as ResultFrame;
const isCourseRun = (result: PlayResult): boolean => playResultRun(result) !== 'single';

/** The numbers LR2's and beatoraja's ids share. */
function shownNumbers(number: (id: number) => number | undefined) {
  return {
    exScore: number(LR2_NUM.RESULT_EXSCORE),
    maxCombo: number(LR2_NUM.RESULT_MAX_COMBO),
    perfect: number(110),
    great: number(111),
    good: number(112),
    bad: number(113),
    poor: number(114),
    missCount: number(LR2_NUM.RESULT_MIN_BP),
    gauge: number(107),
    target: number(121),
    recordEXScore: number(LR2_NUM.RESULT_EXSCORE_BEFORE),
    recordMaxCombo: number(LR2_NUM.RESULT_MAX_COMBO_BEFORE),
    recordMissCount: number(LR2_NUM.RESULT_MIN_BP_BEFORE),
  };
}

/** The bars of LR2's score graph, which a skin of beatoraja's dialect draws too. */
const lr2Bars = ({ bargraph }: LR2ResultState) => ({
  targetBar: bargraph(LR2_BARGRAPH.TARGET_SCORE_FINAL),
  recordBar: bargraph(LR2_BARGRAPH.HIGH_SCORE_FINAL),
});

const LR2_LAMPS = ['NO PLAY', 'FAILED', 'EASY', 'NORMAL', 'HARD', 'FULL COMBO'];

function showLR2(play: Play): Shown {
  const state = readLR2Result(frameOf(play), { customOps: [], numbers: [] } as never, new LR2FrameRate());
  const ops = new Set(state.ops);
  return {
    lamp: LR2_LAMPS.find((_name, index) => ops.has(LR2_OP.LAMP_NO_PLAY + index)),
    cleared: ops.has(LR2_OP.RESULT_CLEAR),
    ...shownNumbers(state.number),
    ...lr2Bars(state),
    assisted: undefined,
    savesScore: undefined,
  };
}

/** beatoraja's lamps by number 370. */
const BEATORAJA_LAMPS = [
  'NO PLAY',
  'FAILED',
  'ASSIST EASY',
  'LIGHT ASSIST EASY',
  'EASY',
  'NORMAL',
  'HARD',
  'EX HARD',
  'FULL COMBO',
  'PERFECT',
  'MAX',
];
const SAVES_SCORE_OPS = [LR2_OP.SCORE_SAVE_OFF, LR2_OP.SCORE_SAVE_ON] as const;

function showBeatorajaIds(
  ops: ReadonlySet<number>,
  number: (id: number) => number | undefined,
  bars: Pick<Shown, 'targetBar' | 'recordBar'>,
): Shown {
  return {
    lamp: BEATORAJA_LAMPS[number(370)!],
    cleared: ops.has(LR2_OP.RESULT_CLEAR),
    ...shownNumbers(number),
    ...bars,
    assisted: undefined,
    savesScore: ops.has(SAVES_SCORE_OPS[1]) ? true : ops.has(SAVES_SCORE_OPS[0]) ? false : undefined,
  };
}

const SHOWS: Readonly<Record<Family, (play: Play) => Shown>> = {
  'built-in': showBuiltIn,
  lr2: showLR2,
  beatoraja: (play) => {
    const { input, ops } = readBeatorajaResult(play.result, undefined, { name: 'skin' }, frameOf(play));
    return showBeatorajaIds(new Set(ops), (id) => resolveBeatorajaResultNumber(id, input), {
      targetBar: resolveBeatorajaResultGraphValue(115, input),
      recordBar: resolveBeatorajaResultGraphValue(113, input),
    });
  },
  'beatoraja-csv': (play) => {
    const skin = { customOps: [], numbers: [], dialect: 'beatoraja' } as never;
    const state = readLR2Result(frameOf(play), skin, new LR2FrameRate(), new ResultIds({ name: 'skin' }));
    return showBeatorajaIds(new Set(state.ops), state.number, lr2Bars(state));
  },
};

const words = (own: Partial<Record<ClearLamp, string>>): Readonly<Record<ClearLamp, string>> => ({
  NO_PLAY: 'NO PLAY',
  FAILED: 'FAILED',
  ASSIST_EASY: 'ASSIST EASY',
  LIGHT_ASSIST_EASY: 'LIGHT ASSIST EASY',
  EASY: 'EASY',
  NORMAL: 'NORMAL',
  HARD: 'HARD',
  EX_HARD: 'EX HARD',
  FULL_COMBO: 'FULL COMBO',
  PERFECT: 'PERFECT',
  MAX: 'MAX',
  ...own,
});
const CLEAR = 'CLEAR';

/** Each lamp in a family's words: LR2 has six, the built-in label four, beatoraja every one. */
const LAMP_WORDS: Readonly<Record<Family, Readonly<Record<ClearLamp, string>>>> = {
  'built-in': words({
    ASSIST_EASY: CLEAR,
    LIGHT_ASSIST_EASY: CLEAR,
    EASY: CLEAR,
    NORMAL: CLEAR,
    HARD: CLEAR,
    EX_HARD: CLEAR,
    PERFECT: 'FULL COMBO',
    MAX: 'PERFECT',
  }),
  lr2: words({
    ASSIST_EASY: 'EASY',
    LIGHT_ASSIST_EASY: 'EASY',
    EX_HARD: 'HARD',
    PERFECT: 'FULL COMBO',
    MAX: 'FULL COMBO',
  }),
  beatoraja: words({}),
  'beatoraja-csv': words({}),
};

// The plays.

const NOTES = 10;
const libraryChart = (id: string, totalNotes = NOTES): LibraryChart => ({
  id,
  sourceId: 'songs',
  sourceLabel: 'Songs',
  sourceKind: 'directory',
  chartPath: `${id}.bms`,
  directoryLabel: 'Songs',
  fileLabel: `${id}.bms`,
  title: id,
  totalNotes,
  bpm: 150,
  chart: createEmptyJSON('bms'),
});

interface Counts {
  readonly perfect?: number;
  readonly great?: number;
  readonly good?: number;
  readonly bad?: number;
  readonly poor?: number;
  readonly emptyPoor?: number;
}

/** A play's recorded replay, as far as a result reads it. */
const replayOf = (ruleset: RulesetId, play: Partial<BeMusicReplay['play']> = {}): BeMusicReplay =>
  ({
    chart: { notes: [] },
    play: {
      mode: 'manual',
      rules: createReplayRules(ruleset),
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      ...play,
    },
  }) as unknown as BeMusicReplay;
const AUTO_SCRATCH = { autoScratch: { p1: true, p2: false } } as const;

/** What a play says that its judgments do not. */
type Says = Pick<Facts, 'lamp' | 'cleared' | 'missCount' | 'gauge'> & Partial<Pick<Facts, 'assisted' | 'savesScore'>>;

interface PlayRow {
  readonly ruleset?: RulesetId;
  readonly counts: Counts;
  readonly maxCombo?: number;
  readonly gauge?: Partial<PlayerGaugeSummary>;
  readonly notes?: number;
  /** The notes of the `#CONDITIONAL` branches taken; the engine then says itself whether they were a full combo. */
  readonly playedNotes?: number;
  readonly facts?: Partial<PlayResultFacts>;
  readonly target?: number;
  readonly record?: Partial<BestRecord>;
}

function factsOf(
  row: Pick<PlayRow, 'counts' | 'maxCombo' | 'target' | 'record'> & { readonly notes: number },
  says: Says,
): Facts {
  const { perfect = 0, great = 0, good = 0, bad = 0, poor = 0 } = row.counts;
  return {
    exScore: perfect * 2 + great,
    maxCombo: row.maxCombo ?? perfect + great + good,
    perfect,
    great,
    good,
    bad,
    poor,
    assisted: false,
    savesScore: true,
    target: row.target,
    recordEXScore: row.record?.exScore,
    recordMaxCombo: row.record?.maxCombo,
    recordMissCount: row.record?.missCount,
    targetBar: (row.target ?? 0) / (row.notes * 2),
    recordBar: (row.record?.exScore ?? 0) / (row.notes * 2),
    ...says,
  };
}

/** A play as its session ends it: the engine's last summary through the play state into the result. */
function play(name: string, row: PlayRow, says: Says): Play {
  const { ruleset = 'lr2', notes = NOTES, counts, playedNotes, target } = row;
  const facts = factsOf({ ...row, notes }, says);
  const { exScore, perfect, great, good, bad, poor } = facts;
  const emptyPoor = counts.emptyPoor ?? 0;
  const state = reducePlayState(createPlayState({ gauge: 20, totalSeconds: 100 }), {
    type: 'frame',
    frame: {
      totalSeconds: 100,
      summary: {
        exScore,
        gauge: { current: 82, max: 100, cleared: true, type: 'GROOVE', clearThreshold: 80, ...row.gauge },
      },
    },
  } as unknown as Parameters<typeof reducePlayState>[1]);
  const result = playResultFromPlayState({ ...state, maxCombo: facts.maxCombo } as typeof state, {
    chart: libraryChart('chart', notes),
    score: {
      total: notes,
      perfect,
      great,
      good,
      bad,
      poor,
      emptyPoor,
      exScore,
      score: exScore,
      shownPoor: ruleset === 'lr2' ? poor + emptyPoor : poor,
      ...(playedNotes !== undefined
        ? { playedNoteCount: playedNotes, fullCombo: perfect + great + good === playedNotes }
        : {}),
    },
    seconds: 100,
    tempo: {},
    judgeRuleset: ruleset,
    ...row.facts,
  });
  return {
    name,
    result: target !== undefined ? { ...result, target: { exScore: target, name: 'TARGET' } } : result,
    ...(row.record !== undefined ? { record: row.record as BestRecord } : {}),
    says: facts,
  };
}

const MD5S = ['1', '2', '3'].map((digit) => digit.repeat(32));
const courseOf = (kind: CourseDefinition['kind']): LibraryCourse => {
  const definition = parseBeatorajaCourseData({ name: 'Course', hash: MD5S.map((md5) => ({ md5 })), constraint: [] })!;
  return {
    id: 'course',
    definition: { ...definition, kind },
    stages: ['a', 'b', 'c'].map((id) => ({ title: id, chart: libraryChart(id) })),
    playable: true,
  } as unknown as LibraryCourse;
};

interface CourseRow extends Pick<PlayRow, 'ruleset' | 'counts' | 'maxCombo' | 'target' | 'record'> {
  readonly kind?: CourseDefinition['kind'];
  readonly run: Partial<ReplayCourseResult>;
  /** The options every stage was played with. */
  readonly options?: Partial<BeMusicReplay['play']>;
  /** The stitched play of a NONSTOP run, whose result the run's starts from. */
  readonly stitched?: Play;
}

/** A course run as its course log tells it: three stages of ten notes. */
function courseRun(name: string, row: CourseRow, says: Says): Play {
  const { ruleset = 'lr2', counts } = row;
  const facts = factsOf({ ...row, notes: NOTES * 3 }, says);
  const native = {
    ruleset,
    judge: {
      pgreat: facts.perfect,
      great: facts.great,
      good: facts.good,
      bad: facts.bad,
      poor: facts.poor,
      emptyPoor: counts.emptyPoor ?? 0,
    },
    fast: 0,
    slow: 0,
    exScore: facts.exScore,
    noteCount: NOTES * 3,
    missCount: facts.missCount,
    maxCombo: facts.maxCombo,
    djLevel: 'A',
    gauge: { type: 'GRADE', final: facts.gauge, cleared: facts.cleared },
    stagesPlayed: 3,
    stages: [],
    lamp: facts.lamp,
    ...row.run,
  } as unknown as ReplayCourseResult;
  const log = {
    stages: MD5S.map(() => ({ played: true, replay: replayOf(ruleset, row.options) })),
  } as unknown as BeMusicCourseReplay;
  const course = courseOf(row.kind ?? 'expert');
  const result =
    row.stitched !== undefined
      ? playResultFromNonstopRun(
          course,
          row.stitched.result,
          row.stitched.result.practice === true ? undefined : native,
        )
      : playResultFromCourseRun(course, native, log);
  return {
    name,
    result: row.target !== undefined ? { ...result, target: { exScore: row.target, name: 'TARGET' } } : result,
    ...(row.record !== undefined ? { record: row.record as BestRecord } : {}),
    says: facts,
  };
}

const FULL_COMBO: Counts = { perfect: 9, great: 1 };
const RECORD = { lamp: 'EASY', exScore: 12, maxCombo: 5, missCount: 7 } as const;

/** Three 9 KEY stages stitched into one play, on beatoraja's gauge that runs to 120. */
const NINE_KEY_NONSTOP = play(
  'the stitched play',
  {
    ruleset: 'beatoraja',
    notes: NOTES * 3,
    counts: { perfect: 20, great: 7, bad: 3 },
    gauge: { current: 114, max: 120, type: 'NORMAL', clearThreshold: 85 },
  },
  { lamp: 'NORMAL', cleared: true, missCount: 3, gauge: 95 },
);

/** Three stages stitched into one play under LR2's rules, kept and as a practice, which leaves no course log. */
const NONSTOP_COUNTS: Counts = { perfect: 20, great: 6, bad: 3, poor: 1, emptyPoor: 2 };
const NONSTOP = play(
  'a NONSTOP run',
  { notes: NOTES * 3, counts: NONSTOP_COUNTS },
  { lamp: 'NORMAL', cleared: true, missCount: 6, gauge: 82 },
);
const PRACTISED_NONSTOP = play(
  'a practised NONSTOP run',
  { notes: NOTES * 3, counts: NONSTOP_COUNTS, facts: { practice: true } },
  { lamp: 'NORMAL', cleared: true, missCount: 6, gauge: 82, savesScore: false },
);

const PLAYS: readonly Play[] = [
  play(
    'a clear with empty POORs, against a target and a record',
    { counts: { perfect: 6, great: 2, bad: 1, poor: 1, emptyPoor: 3 }, target: 13, record: RECORD },
    { lamp: 'NORMAL', cleared: true, missCount: 5, gauge: 82 },
  ),
  play(
    'the same under beatoraja’s rules',
    {
      ruleset: 'beatoraja',
      counts: { perfect: 6, great: 2, bad: 1, poor: 1, emptyPoor: 3 },
      gauge: { type: 'NORMAL' },
      target: 13,
      record: RECORD,
    },
    { lamp: 'NORMAL', cleared: true, missCount: 5, gauge: 82 },
  ),
  play(
    'a play below the lamp of its record',
    { counts: { perfect: 6, great: 2, bad: 2 }, record: { ...RECORD, lamp: 'HARD' } },
    { lamp: 'NORMAL', cleared: true, missCount: 2, gauge: 82 },
  ),
  play(
    'a gauge between two percents',
    { counts: { perfect: 6, great: 2, bad: 2 }, gauge: { current: 83.6 }, record: RECORD },
    { lamp: 'NORMAL', cleared: true, missCount: 2, gauge: 83.6 },
  ),
  play(
    'a play that failed before the notes were over',
    {
      counts: { perfect: 4, bad: 1, poor: 1, emptyPoor: 1 },
      gauge: { current: 0, cleared: false, type: 'HARD', clearThreshold: 0 },
      record: RECORD,
    },
    { lamp: 'FAILED', cleared: false, missCount: 7, gauge: 0 },
  ),
  play(
    'an LR2 full combo of GOODs on a gauge below the border',
    { counts: { good: 10 }, gauge: { current: 40, cleared: false }, record: RECORD },
    { lamp: 'FULL_COMBO', cleared: true, missCount: 0, gauge: 40 },
  ),
  play(
    'every note a PGREAT under LR2’s rules',
    { counts: { perfect: 10 }, gauge: { current: 100 }, record: RECORD },
    { lamp: 'FULL_COMBO', cleared: true, missCount: 0, gauge: 100 },
  ),
  play(
    'every note a PGREAT under beatoraja’s rules',
    { ruleset: 'beatoraja', counts: { perfect: 10 }, gauge: { current: 100, type: 'NORMAL' }, record: RECORD },
    { lamp: 'MAX', cleared: true, missCount: 0, gauge: 100 },
  ),
  play(
    'no GOOD under beatoraja’s rules',
    { ruleset: 'beatoraja', counts: FULL_COMBO, gauge: { current: 100, type: 'NORMAL' }, record: RECORD },
    { lamp: 'PERFECT', cleared: true, missCount: 0, gauge: 100 },
  ),
  ...(
    [
      ['lr2', 'EASY'],
      ['beatoraja', 'LIGHT_ASSIST_EASY'],
      ['dx', 'ASSIST_EASY'],
      ['plugout', 'ASSIST_EASY'],
    ] as const
  ).flatMap(([ruleset, lamp]) =>
    (['replay', 'playedReplay'] as const).map((live) =>
      play(
        `an assisted full combo under ${ruleset}${live === 'replay' ? '' : ', played back'}`,
        { ruleset, counts: FULL_COMBO, facts: { [live]: replayOf(ruleset, AUTO_SCRATCH) } },
        { lamp, cleared: true, missCount: 0, gauge: 82, assisted: true, savesScore: false },
      ),
    ),
  ),
  play(
    'a practice',
    { counts: FULL_COMBO, facts: { practice: true }, record: RECORD },
    { lamp: 'FULL_COMBO', cleared: true, missCount: 0, gauge: 82, savesScore: false },
  ),
  play(
    'an AUTO play',
    { counts: { perfect: 10 }, facts: { replay: replayOf('lr2', { mode: 'auto' }), autoPlay: true }, record: RECORD },
    { lamp: 'FULL_COMBO', cleared: true, missCount: 0, gauge: 82 },
  ),
  play(
    'a D-BATTLE',
    { counts: { perfect: 8, bad: 2 }, facts: { replay: replayOf('lr2', { battle: { mode: 'D-BATTLE' } } as never) } },
    { lamp: 'NORMAL', cleared: true, missCount: 2, gauge: 82, assisted: true, savesScore: false },
  ),
  ...(['lr2', 'beatoraja'] as const).map((ruleset) =>
    play(
      `a full combo of the #CONDITIONAL branches taken under ${ruleset}`,
      { ruleset, counts: { perfect: 7, great: 1 }, playedNotes: 8, record: RECORD },
      { lamp: ruleset === 'lr2' ? 'FULL_COMBO' : 'PERFECT', cleared: true, missCount: 0, gauge: 82 },
    ),
  ),
  play(
    'a 9 KEY play on a gauge that runs to 120',
    {
      ruleset: 'beatoraja',
      counts: { perfect: 6, great: 2, bad: 2 },
      gauge: { current: 114, max: 120, type: 'NORMAL', clearThreshold: 85 },
      record: RECORD,
    },
    { lamp: 'NORMAL', cleared: true, missCount: 2, gauge: 95 },
  ),
  courseRun(
    'a course cleared',
    { counts: { perfect: 20, great: 6, bad: 3, poor: 1, emptyPoor: 2 }, maxCombo: 15, run: {} },
    { lamp: 'NORMAL', cleared: true, missCount: 6, gauge: 64 },
  ),
  courseRun(
    'a course cleared with an assisted stage',
    { counts: { perfect: 30 }, options: AUTO_SCRATCH, run: {} },
    { lamp: 'EASY', cleared: true, missCount: 0, gauge: 100, assisted: true, savesScore: false },
  ),
  courseRun(
    'a course over on its first stage',
    {
      counts: { perfect: 8, bad: 1, poor: 1, emptyPoor: 3 },
      run: { stagesPlayed: 1 },
    },
    { lamp: 'FAILED', cleared: false, missCount: 25, gauge: 0 },
  ),
  courseRun(
    'a 9 KEY course whose empty POORs broke its combo',
    { ruleset: 'beatoraja', counts: { perfect: 30, emptyPoor: 2 }, maxCombo: 20, run: { fullCombo: false } },
    { lamp: 'NORMAL', cleared: true, missCount: 2, gauge: 80 },
  ),
  courseRun(
    'a 9 KEY NONSTOP run',
    {
      kind: 'nonstop',
      ruleset: 'beatoraja',
      counts: { perfect: 20, great: 7, bad: 3 },
      run: { gauge: { type: 'NORMAL', final: 95, cleared: true } },
      stitched: NINE_KEY_NONSTOP,
    },
    { lamp: 'NORMAL', cleared: true, missCount: 3, gauge: 95 },
  ),
  courseRun(
    'a course against a target and a record',
    { counts: { perfect: 20, great: 6, bad: 3, poor: 1 }, run: {}, target: 40, record: RECORD },
    { lamp: 'NORMAL', cleared: true, missCount: 4, gauge: 64 },
  ),
  ...[NONSTOP, PRACTISED_NONSTOP].map((stitched) =>
    courseRun(
      `${stitched.name}, against a target and a record`,
      { kind: 'nonstop', counts: NONSTOP_COUNTS, run: {}, stitched, target: 40, record: RECORD },
      { lamp: 'NORMAL', cleared: true, missCount: 6, gauge: 82, savesScore: stitched.says.savesScore },
    ),
  ),
];

// Where the families are not to agree.

interface Exception {
  readonly families: readonly Family[];
  readonly facts: readonly Fact[];
  /** The plays it holds for; every one when absent. */
  readonly when?: (play: Play) => boolean;
  /** What the families show in place of what the play says. */
  readonly shows: (play: Play, fact: Fact) => string | number | boolean | undefined;
  readonly why: string;
}

const emptyPoors = ({ result }: Play): number => result.score.emptyPoor ?? 0;
const BEATORAJA_FAMILIES = ['beatoraja', 'beatoraja-csv'] as const;
const RECORD_FACTS = ['recordEXScore', 'recordMaxCombo', 'recordMissCount'] as const;

const EXCEPTIONS: readonly Exception[] = [
  // The lamp.
  {
    families: ['built-in'],
    facts: ['lamp'],
    when: ({ says }) => says.lamp === 'FULL_COMBO' && says.perfect === NOTES,
    shows: () => 'PERFECT',
    why: 'LR2 has no lamp for a play of PGREATs alone, and the built-in label names it under every ruleset',
  },
  {
    families: ['lr2'],
    facts: ['lamp'],
    when: (played) => !isSavedOnLR2(played.result) || compareClearLamps(lampBefore(played), played.says.lamp) > 0,
    shows: (played) => LAMP_WORDS.lr2[lampBefore(played)],
    why: 'LR2 has no lamp of the play: ops 100-105 are the best record’s, with the play in it once it is saved there',
  },
  // The counts and the gauge.
  {
    families: ['lr2'],
    facts: ['poor'],
    when: (played) => emptyPoors(played) > 0,
    shows: (played) => played.says.poor + emptyPoors(played),
    why: 'LR2 counts an empty POOR as a POOR (number 114); beatoraja has number 420 for them',
  },
  {
    families: ['built-in'],
    facts: ['poor'],
    when: (played) => emptyPoors(played) > 0 && played.result.judgeRuleset === 'lr2',
    shows: (played) => played.says.poor + emptyPoors(played),
    why: 'the built-in skins count the POORs as the play’s ruleset does, and LR2 counts the empty ones',
  },
  {
    families: ['built-in'],
    facts: ['gauge'],
    when: ({ says }) => !Number.isInteger(says.gauge),
    shows: ({ says }) => Math.round(says.gauge),
    why: 'the built-in skins round the percentage',
  },
  {
    families: ['lr2'],
    facts: ['gauge'],
    when: ({ says }) => says.gauge % 2 !== 0,
    shows: ({ says }) => Math.floor(says.gauge / 2) * 2,
    why: 'LR2 shows its gauge in even percents (number 107)',
  },
  {
    families: BEATORAJA_FAMILIES,
    facts: ['gauge'],
    when: ({ says, result }) => !Number.isInteger(says.gauge) || result.finalGauge.max !== 100,
    shows: ({ result }) => Math.trunc(result.finalGauge.current),
    why: 'beatoraja shows the gauge’s value cut to a whole number (number 107), and a 9 KEY gauge runs to 120',
  },
  // The target and the record.
  {
    families: ['lr2', 'beatoraja-csv'],
    facts: ['target'],
    when: ({ says, result }) => says.target === undefined && !isCourseRun(result),
    shows: () => 0,
    why: 'LR2 reads its second player as 0 when nobody fills it, and answers a number beatoraja leaves out',
  },
  {
    families: BEATORAJA_FAMILIES,
    facts: ['target'],
    when: ({ says, result }) => says.target === undefined && isCourseRun(result),
    shows: () => 0,
    why: 'beatoraja always compares a course with a target: without a score for the course it reads NO DATA at 0',
  },
  {
    families: ['lr2'],
    facts: ['target', 'targetBar'],
    when: ({ says, result }) => (says.target === undefined && isCourseRun(result)) || result.run === 'course',
    shows: () => 0,
    why: 'what LR2 shows of a target on an EXPERT / GRADE course result is not documented, so it shows none',
  },
  {
    families: ['lr2', 'beatoraja-csv'],
    facts: RECORD_FACTS,
    when: ({ record }) => record === undefined,
    shows: () => 0,
    why: 'LR2 reads a chart without a record as 0, and answers a number beatoraja leaves out',
  },
  {
    families: ['lr2'],
    facts: [...RECORD_FACTS, 'recordBar'],
    when: ({ record, result }) => record !== undefined && isCourseRun(result),
    shows: () => 0,
    why: 'what LR2 shows of a course’s record on its result is not documented, so it shows none',
  },
  {
    families: ['beatoraja'],
    facts: ['recordEXScore'],
    when: ({ record }) => record === undefined,
    shows: () => 0,
    why: 'beatoraja’s empty record has an EX score of 0, and hides the max combo and the BP it does not have',
  },
  // What a family has no place for.
  {
    families: ['built-in'],
    facts: ['missCount', 'savesScore', 'target', 'targetBar', ...RECORD_FACTS, 'recordBar'],
    shows: () => undefined,
    why: 'the plain built-in result has no BP, target or record on it',
  },
  {
    families: ['lr2', ...BEATORAJA_FAMILIES],
    facts: ['assisted'],
    shows: () => undefined,
    why: 'only the built-in skins name an assisted play; beatoraja says whether the score is saved (ops 60 and 61)',
  },
  {
    families: ['lr2'],
    facts: ['savesScore'],
    shows: () => undefined,
    why: 'LR2’s ops 60-66 are the options selected, and not the play’s',
  },
];

/** Whether LR2 has the play in the best record its result shows: not a play saved nowhere, or in a slot of its own. */
function isSavedOnLR2({ practice, autoPlay, battleMode }: PlayResult): boolean {
  return practice !== true && autoPlay !== true && battleMode !== 'D-BATTLE';
}

/** The lamp of the best record an LR2 result shows: a course's is not shown there. */
const lampBefore = ({ record, result }: Play): ClearLamp =>
  record === undefined || isCourseRun(result) ? 'NO_PLAY' : record.lamp;

/** A fact as `family` is to show it when nothing says otherwise. */
function expected({ says }: Play, family: Family, fact: Fact): Shown[Fact] {
  return fact === 'lamp' ? LAMP_WORDS[family][says.lamp] : says[fact];
}

const exceptionsFor = (play: Play, family: Family, fact: Fact): readonly Exception[] =>
  EXCEPTIONS.filter(
    ({ families, facts, when }) => families.includes(family) && facts.includes(fact) && when?.(play) !== false,
  );

describe('the families show the same result', () => {
  for (const played of PLAYS) {
    it.each(FAMILIES)(`${played.name}: %s`, (family) => {
      const shown = SHOWS[family](played);
      const wanted = Object.fromEntries(
        FACTS.map((fact) => {
          const [exception, second] = exceptionsFor(played, family, fact);
          expect(second, `${fact} has two exceptions`).toBeUndefined();
          return [fact, exception !== undefined ? exception.shows(played, fact) : expected(played, family, fact)];
        }),
      );
      expect(shown).toEqual(wanted);
    });
  }

  it('makes no exception where the families agree', () => {
    for (const exception of EXCEPTIONS) {
      for (const family of exception.families) {
        for (const fact of exception.facts) {
          const differs = PLAYS.some(
            (played) =>
              exceptionsFor(played, family, fact).includes(exception) &&
              exception.shows(played, fact) !== expected(played, family, fact),
          );
          expect(differs, `${family} ${fact}: ${exception.why}`).toBe(true);
        }
      }
    }
  });
});
