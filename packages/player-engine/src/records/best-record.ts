import type { ChartPlayOptionProgram, ChartPlayVariant } from '@be-music/chart-model';
import { withoutUndefined, type EveryField } from '@be-music/shared-utils/core';
import { chartNotesCopyRuns } from '../core/chart-notes-options.ts';
import { isBmsonRecoveryDisabled } from '../ruleset/bmson-total.ts';
import type { PlayerSummary } from '../core/engine-types.ts';
import type { JudgmentKind, ScoreSummary } from '../ruleset/score.ts';
import type { BeMusicCourseReplay } from '../replay/course.ts';
import type { ReplayJudgmentCounts } from '../replay/format.ts';
import { playedAtAnotherTempo } from '../replay/view.ts';
import {
  betterClearLamp,
  compareClearLamps,
  resolveClearLamp,
  resolveMissCount,
  type ClearLamp,
  type PlayClearLampFacts,
} from '../ruleset/clear-lamp.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import { countJudgedNotes, resolveResultJudgments } from '../ruleset/judgment-totals.ts';
import {
  applyRecordPolicyLamp,
  classifyReplayAssists,
  resolveAssistClass,
  type RecordPolicy,
} from './assist-policy.ts';

/** The judgments of one play. The empty POORs stay apart from the POOR judgments, whatever the ruleset's readout does. */
export interface RecordJudgments {
  readonly perfect: number;
  readonly great: number;
  readonly good: number;
  readonly bad: number;
  readonly poor: number;
  readonly emptyPoor: number;
}

/** How many of each judgment's timed hits were early and late. */
export type RecordEarlyLate = Readonly<Record<JudgmentKind, { readonly early: number; readonly late: number }>>;

/**
 * A player's best record on a chart or a course under one judge ruleset: the best clear lamp, EX-SCORE, max combo and BP
 * over its plays, each kept on its own (the best EX-SCORE may come from another play than the best lamp), and how many
 * plays it counts. A host keeps one per chart (or course) and judge ruleset.
 *
 * `score`, `judgments` and `earlyLate` are of the play with the best EX-SCORE, as LR2 and beatoraja keep them. A record
 * from before a field was kept lacks it until a play writes it.
 */
export interface BestRecord {
  /** The best clear lamp so far. */
  lamp: ClearLamp;
  exScore?: number;
  maxCombo?: number;
  /** The fewest BP (see `resolveMissCount`). */
  missCount?: number;
  /** How many plays the record counts. */
  playCount?: number;
  /** How many of them cleared and how many failed, counted since the record keeps them; absent = none. */
  clearCount?: number;
  failCount?: number;
  /** The displayed score of the play with the best EX-SCORE (LR2's money score). */
  score?: number;
  /** The judgments of the play with the best EX-SCORE. */
  judgments?: RecordJudgments;
  earlyLate?: RecordEarlyLate;
  /** When the last play ended, in ms since the epoch. */
  lastPlayedAtMs?: number;
  /** The options the chart was cleared with, as LR2 keeps them (`resolveLR2ClearOptions`): bit n is LR2's op 118 + n. */
  lr2ClearOptions?: number;
}

/** What one finished play (or course run) contributes to a best record. */
export interface RecordPlay {
  lamp: ClearLamp;
  exScore: number;
  maxCombo: number;
  /** BP (see `resolveMissCount`). */
  missCount: number;
  /** The displayed score (LR2's money score), the judgments and their early / late hits. */
  score?: number;
  judgments?: RecordJudgments;
  earlyLate?: RecordEarlyLate;
  /** When the play ended, in ms since the epoch. */
  playedAtMs?: number;
  /** The options the play cleared with (`resolveLR2ClearOptions`). */
  lr2ClearOptions?: number;
}

/**
 * The facts of the play with the best EX score: the play's when it beats the record's EX score, else the record's own.
 * An equal EX score changes nothing (OpenLR2 `SaveResult`, beatoraja `ScoreData.update`).
 */
function bestScoreFacts(
  previous: BestRecord | undefined,
  play: RecordPlay,
): EveryField<Pick<BestRecord, 'score' | 'judgments' | 'earlyLate'>> {
  const { score, judgments, earlyLate }: Pick<BestRecord, 'score' | 'judgments' | 'earlyLate'> =
    play.exScore > (previous?.exScore ?? 0) ? play : (previous ?? {});
  return { score, judgments, earlyLate };
}

/** What every kept play moves, assisted or not: when the chart was last played and the options it was cleared with. */
function playFacts(
  previous: BestRecord | undefined,
  play: RecordPlay,
): EveryField<Pick<BestRecord, 'lastPlayedAtMs' | 'lr2ClearOptions'>> {
  const lr2ClearOptions = (previous?.lr2ClearOptions ?? 0) | (play.lr2ClearOptions ?? 0);
  return {
    lastPlayedAtMs: play.playedAtMs ?? previous?.lastPlayedAtMs,
    lr2ClearOptions: lr2ClearOptions !== 0 ? lr2ClearOptions : undefined,
  };
}

/** The higher EX score and max combo and the lower BP, each kept on its own. */
function bestCounts(
  previous: BestRecord | undefined,
  play: RecordPlay,
): EveryField<Pick<BestRecord, 'exScore' | 'maxCombo' | 'missCount'>> {
  return {
    exScore: Math.max(previous?.exScore ?? 0, play.exScore),
    maxCombo: Math.max(previous?.maxCombo ?? 0, play.maxCombo),
    missCount: previous?.missCount === undefined ? play.missCount : Math.min(previous.missCount, play.missCount),
  };
}

/** One more play, counted as a clear or a fail by the lamp it earned. */
function playCounts(
  previous: BestRecord | undefined,
  lamp: ClearLamp,
): EveryField<Pick<BestRecord, 'playCount' | 'clearCount' | 'failCount'>> {
  const cleared = compareClearLamps(lamp, 'FAILED') > 0;
  const clearCount = (previous?.clearCount ?? 0) + (cleared ? 1 : 0);
  const failCount = (previous?.failCount ?? 0) + (cleared ? 0 : 1);
  return {
    playCount: (previous?.playCount ?? 0) + 1,
    clearCount: clearCount > 0 ? clearCount : undefined,
    failCount: failCount > 0 ? failCount : undefined,
  };
}

/**
 * Merges `play` into `previous`: the better lamp, the higher EX score and max combo, the lower BP, and one more play.
 * Every best is kept on its own, as LR2 and beatoraja do. A record that lacks a field takes the play's. The displayed
 * score and the judgments go with the EX score, and the play counts as a clear or a fail by its lamp.
 *
 * With a record policy (`resolveRecordPolicy`), the play's lamp is limited first (`applyRecordPolicyLamp`), and a play
 * whose policy blocks score updates (an assisted play) moves only the lamp, the counts, the date and the options it
 * cleared with, as LR2 and beatoraja keep an assisted play: the record's EX score, max combo and BP stay as they were
 * (absent on a first play).
 */
export function mergeBestRecord(
  previous: BestRecord | undefined,
  play: RecordPlay,
  policy?: Pick<RecordPolicy, 'updatesScore' | 'lamp'>,
): BestRecord {
  if (policy !== undefined && !policy.updatesScore) {
    const lamp = applyRecordPolicyLamp(play.lamp, policy);
    return withoutUndefined<BestRecord>({
      lamp: previous === undefined ? lamp : betterClearLamp(previous.lamp, lamp),
      exScore: previous?.exScore,
      maxCombo: previous?.maxCombo,
      missCount: previous?.missCount,
      score: previous?.score,
      judgments: previous?.judgments,
      earlyLate: previous?.earlyLate,
      ...playCounts(previous, lamp),
      ...playFacts(previous, play),
    });
  }
  if (policy !== undefined) play = { ...play, lamp: applyRecordPolicyLamp(play.lamp, policy) };
  return withoutUndefined<BestRecord>({
    lamp: previous === undefined ? play.lamp : betterClearLamp(previous.lamp, play.lamp),
    ...bestCounts(previous, play),
    ...playCounts(previous, play.lamp),
    ...bestScoreFacts(previous, play),
    ...playFacts(previous, play),
  });
}

/** The lamps from FULL COMBO up: the only ones a course stage writes into its chart's record. */
const FULL_COMBO_LAMPS: ReadonlySet<ClearLamp> = new Set<ClearLamp>(['FULL_COMBO', 'PERFECT', 'MAX']);

/**
 * Merges an EXPERT / GRADE course stage's play into its chart's record, as LR2 keeps one (OpenLR2 L9043-L9192): the
 * higher EX score and max combo and the lower BP, and the FULL COMBO lamp (PERFECT and MAX too) when the stage earned
 * one, but neither the clear lamp nor the play, clear and fail counts. A chart without a record gets one at `NO_PLAY`
 * (or the full-combo lamp) without a play count.
 */
export function mergeCourseStageRecord(previous: BestRecord | undefined, play: RecordPlay): BestRecord {
  const lamp = previous?.lamp ?? 'NO_PLAY';
  return withoutUndefined<BestRecord>({
    lamp: FULL_COMBO_LAMPS.has(play.lamp) && compareClearLamps(play.lamp, lamp) > 0 ? play.lamp : lamp,
    playCount: previous?.playCount,
    clearCount: previous?.clearCount,
    failCount: previous?.failCount,
    ...bestCounts(previous, play),
    ...bestScoreFacts(previous, play),
    ...playFacts(previous, play),
  });
}

/** A finished play's result, as a host's result screen gets it (`BeMusicResultData` is one). */
export interface RecordPlayResult {
  /** The play's clear lamp (`resolveClearLamp`); without one the record falls back to the gauge's verdict. */
  lamp?: ClearLamp;
  cleared: boolean;
  maxCombo: number;
  score: Pick<
    ScoreSummary,
    | 'total'
    | 'perfect'
    | 'great'
    | 'good'
    | 'bad'
    | 'poor'
    | 'emptyPoor'
    | 'minePoor'
    | 'judgedNotes'
    | 'exScore'
    | 'playedNoteCount'
  > &
    Partial<Pick<ScoreSummary, 'score'>>;
  /** The POOR judgments alone, when `score.poor` also counts the empty POORs (a result under LR2 shows them so). */
  judgedPoor?: number;
  /** How many of each judgment's timed hits were early and late. */
  earlyLate?: RecordEarlyLate;
}

/** The judgment counts of `score`, whose POOR counts no empty POOR. */
function recordJudgments(score: RecordJudgments): RecordJudgments {
  const { perfect, great, good, bad, poor, emptyPoor } = score;
  return { perfect, great, good, bad, poor, emptyPoor };
}

/**
 * What a play's result contributes to its chart's record: its lamp (a result without one falls back to its gauge's
 * verdict, `NORMAL` or `FAILED`), EX score, max combo and BP (BAD + POOR + empty POOR, each empty POOR once also where
 * the result's POOR folds them in, plus the notes a play that ended early never judged, as LR2 and beatoraja count them:
 * OpenLR2 L9436-L9439, beatoraja `BMSPlayer` L915), with its displayed score and its judgment counts.
 */
export function recordPlayFromResult(result: RecordPlayResult): RecordPlay {
  const judgments = resolveResultJudgments(result);
  return {
    lamp: result.lamp ?? (result.cleared ? 'NORMAL' : 'FAILED'),
    exScore: result.score.exScore,
    maxCombo: result.maxCombo,
    missCount: resolveMissCount(judgments, unjudgedNotes(judgments)),
    ...(result.score.score !== undefined ? { score: result.score.score } : {}),
    judgments: recordJudgments(judgments),
    ...(result.earlyLate !== undefined ? { earlyLate: result.earlyLate } : {}),
  };
}

/**
 * What a single play given up with ESC contributes to its chart's record, from its result so far: as
 * {@link recordPlayFromResult}, with the `FAILED` lamp and the notes it never reached in its BP, as LR2 and beatoraja
 * save a play quit mid-way (beatoraja `BMSPlayer.stopPlay` L956-L975). A play quit before it judged a note (no PGREAT to
 * BAD) saves nothing, as beatoraja saves none (`createScoreData` L866-L868).
 */
export function abortedRecordPlayFromResult(result: RecordPlayResult): RecordPlay | undefined {
  const { perfect, great, good, bad } = result.score;
  if (perfect + great + good + bad === 0) return undefined;
  return { ...recordPlayFromResult(result), lamp: 'FAILED' };
}

/** A play's final engine summary, as the facts a record reads from it. */
export type RecordPlaySummary = Pick<
  PlayerSummary,
  | 'total'
  | 'perfect'
  | 'great'
  | 'good'
  | 'bad'
  | 'poor'
  | 'emptyPoor'
  | 'minePoor'
  | 'judgedNotes'
  | 'exScore'
  | 'gauge'
  | 'fullCombo'
  | 'playedNoteCount'
> &
  Partial<Pick<PlayerSummary, 'score'>>;

/**
 * What a play contributes to its chart's record from its final engine summary, for a host whose gameplay hands it no
 * result (the beatoraja family): the lamp comes from `resolveClearLamp` under `ruleset`, the rule every result uses, and
 * the BP counts the notes a play that ended early never judged, as {@link recordPlayFromResult}'s does.
 */
export function recordPlayFromSummary(summary: RecordPlaySummary, maxCombo: number, ruleset?: RulesetId): RecordPlay {
  const facts: PlayClearLampFacts = { cleared: summary.gauge?.cleared ?? false, score: summary };
  if (summary.gauge?.type !== undefined) facts.gauge = summary.gauge.type;
  if (summary.gauge?.source !== undefined) facts.gaugeSource = summary.gauge.source;
  if (ruleset !== undefined) facts.ruleset = ruleset;
  return {
    lamp: resolveClearLamp(facts),
    exScore: summary.exScore,
    maxCombo,
    missCount: resolveMissCount(summary, unjudgedNotes(summary)),
    ...(summary.score !== undefined ? { score: summary.score } : {}),
    judgments: recordJudgments(summary),
  };
}

/**
 * The notes of a play its judgments do not cover: those a play that failed or was given up mid-way never judged, of the
 * branches it took on a chart with `#CONDITIONAL` blocks (`playedNoteCount`).
 */
function unjudgedNotes(
  score: Pick<
    ScoreSummary,
    'total' | 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'minePoor' | 'judgedNotes' | 'playedNoteCount'
  >,
): number {
  return (score.playedNoteCount ?? score.total) - countJudgedNotes(score);
}

/**
 * What a course stage's result contributes to its chart's record: the same as {@link recordPlayFromResult}, whose BP
 * already counts the notes a stage that failed mid-way never judged, as LR2 counts a stage's (OpenLR2 L9111-L9113).
 */
export function courseStageRecordPlayFromResult(result: RecordPlayResult): RecordPlay {
  return recordPlayFromResult(result);
}

/** {@link courseStageRecordPlayFromResult} for a stage whose result is its engine summary (the beatoraja family). */
export function courseStageRecordPlayFromSummary(
  summary: RecordPlaySummary,
  maxCombo: number,
  ruleset?: RulesetId,
): RecordPlay {
  return recordPlayFromSummary(summary, maxCombo, ruleset);
}

/**
 * What a course run's result (`ReplayCourseResult`) contributes to the course's record. `score` is the run's displayed
 * score, which the course result does not carry.
 */
export function courseRunRecordPlay(
  result: Pick<RecordPlay, 'lamp' | 'exScore' | 'maxCombo' | 'missCount'> & { judge?: ReplayJudgmentCounts },
  score?: number,
): RecordPlay {
  const { judge } = result;
  return {
    lamp: result.lamp,
    exScore: result.exScore,
    maxCombo: result.maxCombo,
    missCount: result.missCount,
    ...(score !== undefined ? { score } : {}),
    ...(judge !== undefined ? { judgments: recordJudgments({ ...judge, perfect: judge.pgreat }) } : {}),
  };
}

/** How a play was played, as far as keeping a record goes. */
export interface RecordPlayKind {
  autoPlay: boolean;
  /** Effective no-recovery policy, not merely selecting spec mode for an ordinary chart. */
  recoveryDisabled?: boolean;
  replay: boolean;
  /** The player multiplier (`play.tempo`) relative to the chart's rate. A multiplier other than 1 is practice. */
  tempo: number;
  /**
   * A course stage played without its chart's NOTES COPY (#932), which a course leaves out to keep its key mode: the
   * chart's record is of the double-play chart COPY makes, so this single-play stage does not update it.
   */
  chartCopyLeftOut?: boolean;
}

/**
 * Whether a single play counts for its chart's record: not an auto play, not a replay, not a course stage (NONSTOP
 * included: the course keeps the record), a play at another tempo (practice), or effective zero-total no-recovery.
 * The same rule holds whichever
 * skin family plays the chart.
 */
export function playKeepsRecord(play: RecordPlayKind & { course: boolean }): boolean {
  return !play.autoPlay && !play.replay && !play.course && play.tempo === 1 && play.recoveryDisabled !== true;
}

/**
 * Whether a chart's gameplay program copies the chart onto the 2P side outside a course (`774:NOTES_COPY` / `DBLCOPY` on
 * a 5 / 7 KEY chart, #932): its record is then of the double-play chart, and a course stage, which leaves the copy out,
 * plays it with `RecordPlayKind.chartCopyLeftOut`.
 */
export function chartProgramCopiesChart(program: ChartPlayOptionProgram, playVariant: ChartPlayVariant): boolean {
  return chartNotesCopyRuns(program.options.notes, { playVariant, course: false });
}

/**
 * Whether an EXPERT / GRADE course stage also updates its chart's record ({@link mergeCourseStageRecord}): not when it
 * is auto-played, replayed or played at another tempo, as for a single play, nor when it left out its chart's NOTES COPY
 * (the chart's record is of another key mode). A NONSTOP run's stitched play has no stage
 * chart to record.
 */
export function courseStageKeepsRecord(play: RecordPlayKind): boolean {
  return playKeepsRecord({ ...play, course: false }) && play.chartCopyLeftOut !== true;
}

/**
 * Whether a course run played a stage at another tempo at any point (`play.tempo`, `play.tempoChanges`): such a run is
 * practice, so it leaves the course's record alone, as a single play at another tempo leaves the chart's.
 */
export function isCourseRunAtAnotherTempo(courseLog: Pick<BeMusicCourseReplay, 'stages'>): boolean {
  return courseLog.stages.some((entry) => entry.played && playedAtAnotherTempo(entry.replay.play));
}

/**
 * Whether a course run played itself (`play.mode: 'auto'`) on any stage, or on the stitched play of a NONSTOP run: an
 * auto-played run leaves the course's record alone, as an auto play leaves the chart's.
 */
export function isCourseRunAutoPlayed(courseLog: Pick<BeMusicCourseReplay, 'stages' | 'nonstop'>): boolean {
  if (courseLog.nonstop?.replay.play.mode === 'auto') return true;
  return courseLog.stages.some((entry) => entry.played && entry.replay.play.mode === 'auto');
}

/**
 * The assist class of a course run (`resolveAssistClass`): the highest class of its played stages, or of a NONSTOP run's
 * stitched play.
 */
export function resolveCourseRunAssistClass(
  courseLog: Pick<BeMusicCourseReplay, 'stages' | 'nonstop'>,
): ReturnType<typeof resolveAssistClass> {
  const replays =
    courseLog.nonstop !== undefined
      ? [courseLog.nonstop.replay]
      : courseLog.stages.flatMap((entry) => (entry.played ? [entry.replay] : []));
  return resolveAssistClass(replays.flatMap((replay) => classifyReplayAssists(replay)));
}

/**
 * Whether a course run keeps an ordinary record: no autoplay, tempo training, affected zero-total policy or assisted
 * stage (`resolveCourseRunAssistClass`): LR2 saves no course stage with an assist on (`CheckScoreSaveConditon`), and
 * beatoraja turns `updateCourseScore` off and leaves an assisted course clear FAILED.
 */
export function courseRunKeepsRecord(courseLog: Pick<BeMusicCourseReplay, 'stages' | 'nonstop'>): boolean {
  const disabled = (replay: import('../replay/format.ts').BeMusicReplay): boolean =>
    isBmsonRecoveryDisabled(replay.chart, replay.play.bmsonTotalMode);
  return (
    !isCourseRunAutoPlayed(courseLog) &&
    !isCourseRunAtAnotherTempo(courseLog) &&
    resolveCourseRunAssistClass(courseLog) === 'none' &&
    !(courseLog.nonstop !== undefined
      ? disabled(courseLog.nonstop.replay)
      : courseLog.stages.some((entry) => entry.played && disabled(entry.replay)))
  );
}
