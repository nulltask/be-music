import type { LongNoteMode } from '@be-music/chart-model';
import { classifyRulesetJudge, RULESET_JUDGE_NONE } from '../ruleset/judge.ts';
import type { JudgeWindowSetUs } from '../ruleset/definitions.ts';
import {
  isChargeLongNoteMode,
  resolveLNEarlyRelease,
  type LNJudgeIndex,
  type LNTimedJudge,
} from '../ruleset/long-note.ts';
import type { RulesetConfig } from '../ruleset/definitions.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { JudgmentKind } from './scoring.ts';
import type { PlayerUILongNoteMode } from './ui-signal-bus.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Pure judgment rules of the live engine: timing classification, long-note judgment merging and a long
 * note's mode. Shared by the judge core (`judge-core.ts`) and the auto-play driver; nothing here reads a clock.
 */

/**
 * `noteTime - inputTime` in whole microseconds, the unit of the replay's clock and of the ruleset window tables.
 * The difference of two float second values can land a hair outside a window edge that an exact delta sits on (a
 * press 150 ms late reading as 150.0000001 ms), so every window comparison of the judge core goes through this. Each
 * instant is rounded on its own, as the replay holds them.
 */
export function judgeDeltaUs(noteSeconds: number, inputSeconds: number): number {
  return toMicroseconds(noteSeconds) - toMicroseconds(inputSeconds);
}

/** How late (positive) or early an input is, in milliseconds that are whole microseconds like {@link judgeDeltaUs}. */
export function judgeDeltaMs(dueSeconds: number, inputSeconds: number): number {
  return (0 - judgeDeltaUs(dueSeconds, inputSeconds)) / 1000;
}

/** A judgment with the signed timing it was made at (positive = the press was LATE). */
export interface TimedManualJudge {
  kind: JudgmentKind;
  signedDeltaMs: number;
  /** No key was timed: {@link signedDeltaMs} is how far the time had run when the judgment was given up on. */
  untimed?: true;
}

/** Judgment indices, best to worst, in the order the ruleset window sets use. */
export const RULESET_JUDGE_KINDS: readonly [JudgmentKind, JudgmentKind, JudgmentKind, JudgmentKind] = [
  'PERFECT',
  'GREAT',
  'GOOD',
  'BAD',
];

/**
 * Classify a signed timing delta against one ruleset window set, or `undefined` when the press cannot reach the
 * note at all. Both legs of every window matter: beatoraja's seven-key BAD window reaches 280 ms late but only
 * 220 ms early, so "within the BAD width" is not a question that can be asked of an absolute delta.
 *
 * `signedDeltaMs` is the engine's convention (positive = the press was LATE); the window tables use beatoraja's
 * (`noteTime - inputTime`, positive = EARLY), hence the negation.
 */
export function resolveManualJudgmentKind(signedDeltaMs: number, windows: JudgeWindowSetUs): JudgmentKind | undefined {
  const judge = classifyRulesetJudge(Math.round(-signedDeltaMs * 1000), windows);
  return judge === RULESET_JUDGE_NONE ? undefined : RULESET_JUDGE_KINDS[judge];
}

/**
 * Same classification, for contexts where "out of reach" is itself a miss — a long-note end that the player never
 * released inside its window is a POOR, not a non-event.
 */
export function resolveManualTimedJudge(signedDeltaMs: number, windows: JudgeWindowSetUs): TimedManualJudge {
  return {
    kind: resolveManualJudgmentKind(signedDeltaMs, windows) ?? 'POOR',
    signedDeltaMs,
  };
}

function resolveJudgeSeverity(judge: JudgmentKind): number {
  switch (judge) {
    case 'PERFECT':
      return 0;
    case 'GREAT':
      return 1;
    case 'GOOD':
      return 2;
    case 'BAD':
      return 3;
    case 'POOR':
      return 4;
  }
}

/** An LN's single judgment: the worse of head and tail, and on a tie the one further off its mark. */
export function combineLongNoteJudges(head: TimedManualJudge, tail: TimedManualJudge): TimedManualJudge {
  const headSeverity = resolveJudgeSeverity(head.kind);
  const tailSeverity = resolveJudgeSeverity(tail.kind);
  if (headSeverity > tailSeverity) {
    return head;
  }
  if (tailSeverity > headSeverity) {
    return tail;
  }
  return Math.abs(head.signedDeltaMs) >= Math.abs(tail.signedDeltaMs) ? head : tail;
}

const LN_JUDGE_KINDS: readonly JudgmentKind[] = ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'];

/**
 * The single judgment of an LN released before its tail, by the ruleset's rule ({@link resolveLNEarlyRelease}).
 * `releaseDeltaMs` is the release against the tail in the engine's convention (negative = before the tail).
 */
export function resolveLongNoteEarlyReleaseJudge(
  ruleset: Pick<RulesetConfig, 'lnEarlyRelease'>,
  head: TimedManualJudge,
  releaseDeltaMs: number,
  endWindows: JudgeWindowSetUs,
): TimedManualJudge {
  const toRuleset = (judge: TimedManualJudge): LNTimedJudge => ({
    judge: resolveJudgeSeverity(judge.kind) as LNJudgeIndex,
    dmUs: Math.round(-judge.signedDeltaMs * 1000),
  });
  // Whole microseconds, like every other window comparison (see `judgeDeltaUs`).
  const released = resolveLNEarlyRelease(ruleset, toRuleset(head), Math.round(-releaseDeltaMs * 1000), endWindows);
  return { kind: LN_JUDGE_KINDS[released.judge]!, signedDeltaMs: -released.dmUs / 1000 };
}

/** True when a playable note carries a tail — a long / charge note rather than a single hit. */
export function isLongPlayableNote(note: TimedPlayableNote): boolean {
  return typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
}

/** The tail time of a long note, or `undefined` for a single hit. */
export function resolveLongNoteEndSeconds(note: TimedPlayableNote): number | undefined {
  if (typeof note.endSeconds !== 'number' || !Number.isFinite(note.endSeconds) || note.endSeconds <= note.seconds) {
    return undefined;
  }
  return note.endSeconds;
}

/**
 * The long-note mode a note is played in, or `undefined` for a single hit. Preparing a chart names every long note's mode (the
 * format's default where the chart names none); a note a host built without one plays as a CN.
 */
export function resolvePlayableLongNoteMode(note: TimedPlayableNote): LongNoteMode | undefined {
  if (resolveLongNoteEndSeconds(note) === undefined) {
    return undefined;
  }
  return note.longNoteMode ?? 2;
}

/** True when this long note's tail is a judgment of its own (CN and HCN). */
export function longNoteScoresTail(note: TimedPlayableNote): boolean {
  const mode = resolvePlayableLongNoteMode(note);
  return mode !== undefined && isChargeLongNoteMode(mode);
}

/** The long-note mode a log line reports for a note: the chart's mode, LN for anything else. */
export function resolveLoggedLongNoteMode(note: TimedPlayableNote): 1 | 2 | 3 {
  const mode = resolvePlayableLongNoteMode(note);
  return mode === 2 || mode === 3 ? mode : 1;
}

/** The UI-command spelling of a long-note mode. */
export function toUILongNoteMode(mode: LongNoteMode): PlayerUILongNoteMode {
  // An HLN is drawn as the HCN it ticks like; the skin APIs have no mode of their own for it.
  return mode === 3 || mode === 4 ? 'hcn' : mode === 2 ? 'cn' : 'ln';
}

/** An auto-played long note waiting for its tail. */
export interface PendingAutoLongNoteState {
  endSeconds: number;
  note: TimedPlayableNote;
}

/** Inserts a pending auto long note, keeping the queue sorted by tail time (stable for equal tails). */
export function insertPendingAutoLongNote(
  pendingNotes: PendingAutoLongNoteState[],
  note: TimedPlayableNote,
  endSeconds: number,
): void {
  let insertIndex = pendingNotes.length;
  while (insertIndex > 0 && pendingNotes[insertIndex - 1]!.endSeconds > endSeconds) {
    insertIndex -= 1;
  }
  pendingNotes.splice(insertIndex, 0, { endSeconds, note });
}

/** Reads the tails of the pending auto long notes again, after a `#CONDITIONAL` branch moved them. */
export function refreshPendingAutoLongNotes(pendingNotes: PendingAutoLongNoteState[]): void {
  for (const pending of pendingNotes)
    pending.endSeconds = resolveLongNoteEndSeconds(pending.note) ?? pending.endSeconds;
  pendingNotes.sort((left, right) => left.endSeconds - right.endSeconds);
}
