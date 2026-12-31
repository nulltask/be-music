import { lowerBoundBySeconds, type JudgeCandidate } from '../judging.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { JudgeWindowSetUs, RulesetConfig, RulesetWindowTables } from '../ruleset/definitions.ts';
import { judgeWindowEarlyReachUs, judgeWindowLateReachUs, selectJudgeWindowSet } from '../ruleset/judge.ts';
import { longNoteOwesTailMiss, noteLateReachUs } from '../ruleset/long-note.ts';
import type { GaugeJudgeIndex } from '../ruleset/gauge.ts';
import type { GrooveGaugeJudgmentKind } from './groove-gauge.ts';
import { isLongPlayableNote, resolvePlayableLongNoteMode, type TimedManualJudge } from './judge-rules.ts';
import { applyJudgeToSummary, type JudgmentKind } from './scoring.ts';
import type { PlayerUIPassedNote } from './ui-signal-bus.ts';
import {
  JUDGE_TIME_EPSILON_SECONDS,
  type JudgeCoreConfig,
  type JudgeCoreEffectSink,
  type JudgeCoreState,
  type JudgeCoreSummary,
  type WaitingLaneInput,
} from './judge-core-types.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Judge-core scoring: the ruleset windows a judgment reads, and how a judgment moves the
 * score, gauge and combo.
 */

// ---- LR2 negative-BPM reversal --------------------------------------------------------------------------------

/**
 * The clock a press, a release or a long-note hold is judged on. Past an LR2 negative-BPM reversal R it is the
 * mirrored `t' = 2R - now` (OpenLR2 `LR2f.cpp:12624,12931`, LR2body.exe 0x42c25b / 0x42c788): notes around the
 * reversal stay hittable just after it, empty POORs keep firing while the lane's next note is within reach of t', and
 * a long note spanning the reversal BADs on release. t' never passes R, so nothing past it is ever reached. Pure in
 * the true chart time, so replays reproduce it.
 */
export function toJudgeClock(
  config: Pick<JudgeCoreConfig, 'reversalSeconds' | 'reversalAnchor'>,
  seconds: number,
): number {
  const reversal = config.reversalAnchor?.seconds ?? config.reversalSeconds;
  if (reversal === undefined || toMicroseconds(seconds) <= toMicroseconds(reversal)) return seconds;
  // Mirrored in whole microseconds, as the replay mirrors its inputs.
  return (2 * toMicroseconds(reversal) - toMicroseconds(seconds)) / 1e6;
}

/**
 * Clamps a forward pump reference (misses, auto-scratch) strictly BELOW the reversal. The sweeps are inclusive at
 * their reference (some add {@link JUDGE_TIME_EPSILON_SECONDS} on top), while LR2 orders lane notes (op 10+) AFTER the
 * negative BPM (op 8) on the reversal tick, so a note exactly AT the reversal is frozen with the pump.
 */
export function clampToReversal(config: Pick<JudgeCoreConfig, 'reversalSeconds'>, seconds: number): number {
  const reversal = config.reversalSeconds;
  return reversal === undefined ? seconds : Math.min(seconds, reversal - 2 * JUDGE_TIME_EPSILON_SECONDS);
}

// ---- windows --------------------------------------------------------------------------------------------------

/**
 * Signed judge windows in force at a given chart time. The ruleset owns the whole table set — key vs scratch, note
 * vs long-note end, and (LR2 only) the `#EXRANKxx` timeline — so the core never derives a window itself.
 */
export function windowTablesAt(config: JudgeCoreConfig, seconds: number): RulesetWindowTables {
  return config.ruleset.windowsAt(toMicroseconds(seconds));
}

export function judgeWindowsFor(
  config: JudgeCoreConfig,
  channel: string,
  seconds: number,
  longNoteEnd = false,
): JudgeWindowSetUs {
  return selectJudgeWindowSet(windowTablesAt(config, seconds), {
    scratch: config.scratchChannels.has(channel),
    longNoteEnd,
  });
}

/**
 * Widest reach (seconds) any lane can have at `seconds`, used as the candidate search radius. Only a coarse bound:
 * the asymmetric legs are settled against each note's own window set.
 */
export function maxJudgeReachSeconds(config: Pick<JudgeCoreConfig, 'ruleset'>, seconds: number): number {
  const tables = config.ruleset.windowsAt(toMicroseconds(seconds));
  // Unrolled: a fresh array of the four sets on every press showed up in allocation profiles.
  return (
    Math.max(
      judgeWindowLateReachUs(tables.note),
      judgeWindowEarlyReachUs(tables.note),
      judgeWindowLateReachUs(tables.scratch),
      judgeWindowEarlyReachUs(tables.scratch),
      judgeWindowLateReachUs(tables.longNoteEnd),
      judgeWindowEarlyReachUs(tables.longNoteEnd),
      judgeWindowLateReachUs(tables.longScratchEnd),
      judgeWindowEarlyReachUs(tables.longScratchEnd),
      0,
    ) / 1e6
  );
}

/** How far ahead of a note its judgable window opens — when the lane's fallback keysound becomes that note's. */
export function maxJudgeEarlyReachSeconds(config: JudgeCoreConfig, seconds: number): number {
  const tables = windowTablesAt(config, seconds);
  return Math.max(judgeWindowEarlyReachUs(tables.note), judgeWindowEarlyReachUs(tables.scratch), 0) / 1e6;
}

/** The BAD gate of the opening key windows, in seconds — the horizon invisible notes are retired after. */
export function badWindowSeconds(config: JudgeCoreConfig): number {
  // Two divisions on purpose: the engine always derived it through the millisecond readout, and the expiry compare
  // must not move by a rounding step.
  return judgeWindowLateReachUs(config.ruleset.windows.note) / 1000 / 1000;
}

/**
 * How long past its own time a note stays reachable, in microseconds. Resolved from the window set active at THAT NOTE's
 * time and on THAT NOTE's lane: a mid-chart `#EXRANKxx` must not retroactively move the deadline of notes that had
 * already scrolled past under the old rank.
 */
function resolveNoteLateReachUs(config: JudgeCoreConfig, note: TimedPlayableNote): number {
  const { ruleset } = config;
  return noteLateReachUs(
    ruleset,
    judgeWindowsFor(config, note.channel, note.seconds),
    resolvePlayableLongNoteMode(note),
  );
}

/**
 * Whether what is due at `atUs` lies at or past the LR2 reversal, where the frozen event pump never comes. Compared in
 * whole microseconds, as the replay has both instants: in seconds a rounding error can put them the other way round.
 */
export function isFrozenByReversal(config: Pick<JudgeCoreConfig, 'reversalSeconds'>, atUs: number): boolean {
  return config.reversalSeconds !== undefined && atUs >= toMicroseconds(config.reversalSeconds);
}

/** Whether `seconds` is past the LR2 reversal, by at least a microsecond: a press at the reversal itself still counts. */
export function isPastReversal(config: Pick<JudgeCoreConfig, 'reversalSeconds'>, seconds: number): boolean {
  return config.reversalSeconds !== undefined && toMicroseconds(seconds) > toMicroseconds(config.reversalSeconds);
}

/** The microsecond past which a note can no longer be pressed: it is missed once time has moved beyond it. */
export function resolveMissDeadlineUs(config: JudgeCoreConfig, note: TimedPlayableNote): number {
  return toMicroseconds(note.seconds) + resolveNoteLateReachUs(config, note);
}

/** The first of `notes`, which are in time order, that is due at the microsecond of `seconds` or later. */
export function lowerBoundByJudgeUs(notes: readonly JudgeCandidate[], seconds: number): number {
  const atUs = toMicroseconds(seconds);
  let index = lowerBoundBySeconds(notes, seconds - 1e-6);
  while (index < notes.length && toMicroseconds(notes[index]!.seconds) < atUs) index += 1;
  return index;
}

/** Channel order, the tie-break for timed judgments that fall on the same microsecond. */
export function compareJudgeChannels(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

// ---- score ----------------------------------------------------------------------------------------------------

export function applyGaugeJudge(
  state: JudgeCoreState,
  seconds: number,
  judge: GrooveGaugeJudgmentKind,
  emit: JudgeCoreEffectSink,
  reason = 'judge',
): void {
  const previousGauge = state.summary.gauge?.current;
  state.applyGaugeJudge(judge);
  const nextGauge = state.summary.gauge?.current;
  emit({
    kind: 'gauge',
    seconds,
    reason,
    judge,
    delta: previousGauge !== undefined && nextGauge !== undefined ? nextGauge - previousGauge : undefined,
  });
}

export function applyGaugeDelta(
  state: JudgeCoreState,
  seconds: number,
  delta: number,
  reason: string,
  emit: JudgeCoreEffectSink,
): void {
  const previousGauge = state.summary.gauge?.current;
  const failedBefore = state.summary.gauge?.failedMidPlay;
  state.applyGaugeDelta(delta);
  const nextGauge = state.summary.gauge?.current;
  // Even a delta of nothing settles a gauge that sits on its floor.
  if (previousGauge === nextGauge && state.summary.gauge?.failedMidPlay === failedBefore) {
    return;
  }
  emit({
    kind: 'gauge',
    seconds,
    reason,
    delta: previousGauge !== undefined && nextGauge !== undefined ? nextGauge - previousGauge : undefined,
  });
}

/**
 * One Hell Charge tick on the gauge (see `HCNTickCounter`): the ruleset's held tick while the lane gains, its released
 * tick while it loses (beatoraja: GREAT ×0.5 and BAD ×0.5 of the judge table).
 */
export function applyHCNGaugeTick(
  state: JudgeCoreState,
  seconds: number,
  gain: boolean,
  emit: JudgeCoreEffectSink,
): void {
  if (isJudgingClosed(state)) {
    return;
  }
  const tick = state.config.ruleset.hcnTick;
  const previousGauge = state.summary.gauge?.current;
  const failedBefore = state.summary.gauge?.failedMidPlay;
  state.applyGaugeTick(
    (gain ? tick.heldJudge : tick.releasedJudge) as GaugeJudgeIndex,
    gain ? tick.heldRate : tick.releasedRate,
  );
  const nextGauge = state.summary.gauge?.current;
  if (previousGauge === nextGauge && state.summary.gauge?.failedMidPlay === failedBefore) {
    return;
  }
  emit({
    kind: 'gauge',
    seconds,
    reason: gain ? 'hold-gain' : 'hold-drain',
    delta: previousGauge !== undefined && nextGauge !== undefined ? nextGauge - previousGauge : undefined,
  });
}

export function setCombo(
  state: JudgeCoreState,
  seconds: number,
  value: number,
  reason: string,
  emit: JudgeCoreEffectSink,
  judge?: string,
  channel?: string,
): void {
  emit({ kind: 'combo', seconds, value, reason, judge, channel });
  state.combo = value;
}

function applyFastSlow(summary: JudgeCoreSummary, judge: JudgmentKind, signedDeltaMs: number): void {
  if (judge === 'GREAT' || judge === 'GOOD') {
    if (signedDeltaMs < 0) {
      summary.fast += 1;
    } else if (signedDeltaMs > 0) {
      summary.slow += 1;
    }
  }
}

export function markScorableJudged(state: JudgeCoreState, note: TimedPlayableNote): boolean {
  if (note.judged) {
    return false;
  }
  note.judged = true;
  state.remainingScorableNotes -= 1;
  return true;
}

export function markLandmineJudged(state: JudgeCoreState, note: TimedLandmineNote): boolean {
  if (note.judged) {
    return false;
  }
  note.judged = true;
  state.remainingLandmineNotes -= 1;
  return true;
}

export function markInvisibleJudged(state: JudgeCoreState, note: TimedPlayableNote): boolean {
  if (note.judged) {
    return false;
  }
  note.judged = true;
  state.remainingInvisibleNotes -= 1;
  return true;
}

/**
 * True when a long note the player never held contributes a SECOND miss for its tail. Charge modes score head and
 * tail separately, so a note missed at the head owes two POORs — except under That-Which-Must-Not-Be-Named, where a broken head cancels the
 * tail outright (`headBadSkipsTail`).
 */
export function noteOwesTailMiss(ruleset: RulesetConfig, note: TimedPlayableNote): boolean {
  return longNoteOwesTailMiss(ruleset, isLongPlayableNote(note) ? resolvePlayableLongNoteMode(note) : undefined);
}

/**
 * True once judging has stopped: the survival gauge emptied in a play that ends on failure
 * (`JudgeCoreConfig.endOnFailure`). Nothing after the judgment that emptied it counts — no tally, combo, gauge or
 * fast / slow.
 */
export function isJudgingClosed(state: JudgeCoreState): boolean {
  return !state.judgesWaitingInput && state.config.endOnFailure && state.summary.gauge?.failedMidPlay === true;
}

/** Leaves `input` waiting for the next `#CONDITIONAL` block (`judgeWaitingInputs`). */
export function waitForBlock(state: JudgeCoreState, input: WaitingLaneInput): void {
  state.waitingInputs.push(isJudgingClosed(state) ? { ...input, closed: true } : input);
}

/**
 * Shows the POOR image for a BAD, a POOR or an empty POOR, once the judgment has moved the combo. This is the only place
 * that decides it: every host, skin family, bmson `miss` event and `#TEXT00` follows the effect. A mine shows none (LR2's
 * `ApplyJudgeMine` leaves the miss layer alone, and beatoraja charges the gauge only).
 */
export function showPoorBGA(state: JudgeCoreState, seconds: number, emit: JudgeCoreEffectSink): void {
  if (state.config.ruleset.poorBGAOnlyWithoutCombo && state.combo > 0) return;
  emit({ kind: 'poor-bga', seconds });
}

/** What a judgment does to its note (see {@link applyResolvedManualJudge}). */
export interface JudgedNote {
  readonly note: TimedPlayableNote;
  /** The head of a charge note, whose tail is judged on its own. */
  readonly isHead?: boolean;
  /** A judgment of a long note: its head in a charge mode, or the whole note. */
  readonly longNote?: boolean;
  /** A BAD that leaves its note to be judged again (`RulesetConfig.oneMissPerNote`). */
  readonly keepsNote?: boolean;
}

/** Applies `judge` to a note of the lane `channel`. */
export function applyResolvedManualJudge(
  state: JudgeCoreState,
  channel: string,
  judge: TimedManualJudge,
  atSeconds: number,
  emit: JudgeCoreEffectSink,
  { note, isHead = false, longNote = false, keepsNote = false }: JudgedNote,
): void {
  if (isJudgingClosed(state)) {
    return;
  }
  const { summary } = state;
  const deltaMs = Math.abs(judge.signedDeltaMs);
  applyJudgeToSummary(summary, judge.kind, state.scoreTracker, keepsNote);
  applyGaugeJudge(state, atSeconds, judge.kind, emit);
  state.onJudgment?.({
    kind: judge.kind,
    seconds: atSeconds,
    channel,
    note,
    settlesNote: !isHead && !keepsNote,
    ...(judge.untimed === true ? {} : { signedDeltaMs: judge.signedDeltaMs }),
  });
  if (judge.kind === 'PERFECT' || judge.kind === 'GREAT' || judge.kind === 'GOOD') {
    applyFastSlow(summary, judge.kind, judge.signedDeltaMs);
    setCombo(state, atSeconds, state.combo + 1, 'judge', emit, judge.kind, channel);
    if (!state.config.omitTraceEffects) {
      emit({
        kind: 'trace',
        name: 'judge',
        seconds: atSeconds,
        fields: [
          ['result', judge.kind],
          ['channel', channel],
          ['deltaMs', Math.round(deltaMs)],
        ],
      });
    }
    emit({
      kind: 'judge-combo',
      seconds: atSeconds,
      judge: judge.kind,
      combo: state.combo,
      channel,
      signedDeltaMs: judge.signedDeltaMs,
      ...(longNote ? { longNote } : {}),
    });
    return;
  }
  if (judge.kind === 'BAD') {
    setCombo(state, atSeconds, 0, 'judge', emit, 'BAD', channel);
    showPoorBGA(state, atSeconds, emit);
    if (!state.config.omitTraceEffects) {
      emit({
        kind: 'trace',
        name: 'judge',
        seconds: atSeconds,
        fields: [
          ['result', 'BAD'],
          ['channel', channel],
          ['deltaMs', Math.round(deltaMs)],
        ],
      });
    }
    emit({
      kind: 'judge-combo',
      seconds: atSeconds,
      judge: 'BAD',
      combo: state.combo,
      channel,
      signedDeltaMs: judge.signedDeltaMs,
      ...(longNote ? { longNote } : {}),
      ...(keepsNote ? { keepsNote } : {}),
    });
    return;
  }
  setCombo(state, atSeconds, 0, 'judge', emit, 'POOR', channel);
  showPoorBGA(state, atSeconds, emit);
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'judge',
      seconds: atSeconds,
      fields: [
        ['result', 'POOR'],
        ['channel', channel],
        ['deltaMs', Math.round(deltaMs)],
      ],
    });
  }
  emit({
    kind: 'judge-combo',
    judge: 'POOR',
    combo: state.combo,
    channel,
    signedDeltaMs: judge.signedDeltaMs,
    ...(longNote ? { longNote } : {}),
  });
}

/**
 * Lets a note that drew its one miss go by (`RulesetConfig.oneMissPerNote`): it counts as judged without a POOR, and a
 * host hears that it is missed.
 */
export function passChargedNote(state: JudgeCoreState, note: TimedPlayableNote, emit: JudgeCoreEffectSink): void {
  if (isJudgingClosed(state)) return;
  if (state.summary.judgedNotes !== undefined) state.summary.judgedNotes += 1;
  if (!noteOwesTailMiss(state.config.ruleset, note))
    emit({ kind: 'ui', command: { kind: 'note-passed', ...describePassedNote(note) } });
}

/** A note that went by after it drew its one miss, as a host hears of it: at the press that drew the miss. */
export function describePassedNote({ channel, seconds, missDeltaMs = 0 }: TimedPlayableNote): PlayerUIPassedNote {
  return { channel, seconds: seconds + missDeltaMs / 1000, deltaMs: missDeltaMs };
}

/** Charges a POOR (gauge + tally) with no other cue — the second judgment a missed charge note owes. */
export function applyTailMissPoor(
  state: JudgeCoreState,
  note: TimedPlayableNote,
  seconds: number,
  emit: JudgeCoreEffectSink,
): void {
  if (isJudgingClosed(state)) {
    return;
  }
  applyJudgeToSummary(state.summary, 'POOR', state.scoreTracker);
  applyGaugeJudge(state, seconds, 'POOR', emit, 'miss');
  state.onJudgment?.({ kind: 'POOR', seconds, channel: note.channel, note, settlesNote: true });
}
