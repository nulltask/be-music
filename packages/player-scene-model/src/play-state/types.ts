// The gauge's percentage is the engine's one reading of it, which every screen shares.
export { gaugePercent } from '@be-music/player-engine/ruleset';

/** A judgment of a note, best first. */
export type JudgmentKind = 'PERFECT' | 'GREAT' | 'GOOD' | 'BAD' | 'POOR';

/** The judgments, best first. */
export const JUDGMENT_KINDS: readonly JudgmentKind[] = ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'];

/** Whether `value` names a judgment. */
export function isJudgmentKind(value: unknown): value is JudgmentKind {
  return typeof value === 'string' && (JUDGMENT_KINDS as readonly string[]).includes(value);
}

/** A play side. `'2P'` only exists in double play. */
export type PlaySide = '1P' | '2P';

/** One timed judgment: when it happened, how early or late, and what it was. */
export interface JudgmentTiming {
  /** Play-clock ms of the judgment. */
  atMs: number;
  /** Signed offset (ms): > 0 late, < 0 early. */
  deltaMs: number;
  judge: JudgmentKind;
  /** Lane channel of the judged note. */
  channel?: string;
}

/**
 * One judgment that settled a note, timed or not: an autoplayed note has no timing. A BAD that leaves its note on the
 * lane is none, and a note that then goes by has a POOR at the time of the press that drew its miss.
 */
export interface PlayJudgment {
  judge: JudgmentKind;
  /** The chart second it was made at. */
  seconds: number;
  /** Signed offset (ms): > 0 late, < 0 early; absent for an autoplayed note. A missed note's is how late it was given up. */
  deltaMs?: number;
  /** Lane channel of the judged note. */
  channel?: string;
}

/** How early and how late a press may be for a judgment, both as positive ms. */
export interface PlayJudgeWindow {
  readonly earlyMs: number;
  readonly lateMs: number;
}

/** The judge windows of a play's key lanes, as its ruleset and its chart's rank set them. */
export type PlayJudgeWindows = Readonly<Record<'perfect' | 'great' | 'good' | 'bad', PlayJudgeWindow>> & {
  /** The window of an empty POOR, when the ruleset has one. */
  readonly emptyPoor?: PlayJudgeWindow;
};

/**
 * One sample of the gauge graph. `progress` is the chart-time fraction (0 = the start, 1 = the end of the chart); `value`
 * is the gauge in percent (0..100) at that moment.
 */
export interface GaugeHistorySample {
  progress: number;
  value: number;
}

/** One sample of the EX-score graph: the EX score (0..`total × 2`) at a chart-time fraction. */
export interface ScoreHistorySample {
  progress: number;
  exScore: number;
}

/** One play side's lane covers as drawn, each part a fraction (0..1) of the lane height; 0 = none. */
export interface LaneCover {
  side: PlaySide;
  /** SUDDEN+: the cover over the top of the lanes. */
  sudden: number;
  /** HIDDEN+: the cover just above the judgement line. */
  hidden: number;
  /** LIFT: how far the judgement line is raised. */
  lift: number;
}

/**
 * A gauge on its own scale, as its ruleset runs it. Most run to 100; beatoraja's recovery gauges on 9 KEY run to 120
 * with a border of 65 or 85, and beatoraja shows the value itself, where LR2 shows a percentage.
 */
export interface PlayGauge {
  readonly current: number;
  readonly max: number;
  /** The clear border, on the scale of {@link current}; absent when the play did not report it. */
  readonly border?: number;
  /** The TOTAL it ran on (a bmson `total` or a missing `#TOTAL` resolved); absent when the play did not report it. */
  readonly total?: number;
}

/**
 * The gauge as the engine reports it on a frame (`PlayerGaugeSummary`): its value out of `max`, the ruleset's gauge id
 * and its verdict.
 */
export interface PlayGaugeInput {
  readonly current: number;
  readonly max: number;
  readonly initial?: number;
  readonly clearThreshold?: number;
  readonly effectiveTotal?: number;
  readonly cleared: boolean;
  readonly type?: string;
  /** The source of the gauge `type` names, when it is not the judge ruleset's own (`lr2:HARD` under beatoraja judging). */
  readonly source?: string;
}

/**
 * What a play state reads of an engine frame (`PlayerUIFramePayload`): the chart's length and the running score. The
 * combo, the max combo and a course stage's course combo, when the frame carries them, are the engine's own and win over
 * what the judgments counted.
 */
export interface PlayFrameInput {
  readonly totalSeconds: number;
  readonly summary: {
    readonly exScore: number;
    readonly gauge?: PlayGaugeInput;
    readonly combo?: number;
    readonly maxCombo?: number;
    readonly course?: { readonly combo: number; readonly maxCombo: number };
  };
}

/** One judgment a seek rebuilt (`PlayerUISeekJudgment`), in the order the play made it. */
export interface PlaySeekJudgment extends PlayJudgeInput {
  /** The chart second it was made at. */
  readonly seconds: number;
  /** The gauge right after it, out of the gauge's `max`. */
  readonly gauge?: number;
  /** The EX score right after it. */
  readonly exScore: number;
}

/**
 * What the engine rebuilt a play to when it sought (`PlayerUISeekSnapshot`): the summary at the second sought, with the
 * combo and max combo, and every judgment before it.
 */
export interface PlaySeekSnapshot {
  readonly summary: PlayFrameInput['summary'];
  readonly combo: number;
  readonly maxCombo: number;
  readonly judgments: readonly PlaySeekJudgment[];
  /** The notes that went by after they had drawn their miss. */
  readonly passedNotes?: readonly PlayPassedNote[];
}

/** What a play state reads of a judgment the engine published (`PlayerJudgeComboSignalState`). */
export interface PlayJudgeInput {
  readonly judge: string;
  /** The running combo after the judgment. */
  readonly combo: number;
  readonly channel?: string;
  /** Signed offset (ms), when the judgment has a timing (not an autoplayed note, a mine or a miss). */
  readonly deltaMs?: number;
  /** A POOR that takes no note: an empty POOR, or the one that sums up the notes a stopped play left. */
  readonly poor?: 'empty' | 'remaining';
  /** A BAD that leaves its note on the lane, to be judged again (`RulesetConfig.oneMissPerNote`). */
  readonly keepsNote?: true;
}

/** A note that went by after it had drawn its one miss (`PlayerUIPassedNote`): missed, without a judgment. */
export interface PlayPassedNote {
  readonly channel: string;
  /** The chart second of the press that drew the miss. */
  readonly seconds: number;
  /** How late (ms, < 0 early) that press was. */
  readonly deltaMs: number;
}

/**
 * The judgment counts of a play (`ScoreSummary` / `PlayerSummary`): what a finished play's max combo and a result are
 * read from.
 */
export interface PlayScoreInput {
  readonly fullCombo?: boolean;
  readonly total: number;
  readonly perfect: number;
  readonly great: number;
  readonly good: number;
  readonly bad: number;
  readonly poor: number;
  /** LR2's mine hits counted into `poor`. */
  readonly minePoor?: number;
  /** The notes judged, where the counts cannot tell (`PlayerSummary.judgedNotes`). */
  readonly judgedNotes?: number;
}
