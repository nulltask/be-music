import { retireDummyNotes } from './dummy-notes.ts';
import { keepJudgedTail, nextConditionalSeconds } from './conditional-play.ts';
import { advanceJudgeConditionalBlocks } from './judge-core-conditional.ts';
import { resolveJudgedZoneDueUs, retireZoneInnerNotes, settlePressedJudgedZone } from './judge-core-zone.ts';
import { advancePlugoutHiddenSounds, notePlugoutLaneJudged } from './plugout-lane-sound.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { judgeWindowLateReachUs } from '../ruleset/judge.ts';
import { addHCNPassing, hasHellChargeTicks, HCNTickCounter, isChargeLongNoteMode } from '../ruleset/long-note.ts';
import {
  judgeDeltaMs,
  judgeDeltaUs,
  combineLongNoteJudges,
  insertPendingAutoLongNote,
  longNoteScoresTail,
  resolveLoggedLongNoteMode,
  resolveLongNoteEndSeconds,
  resolveLongNoteEarlyReleaseJudge,
  resolveManualTimedJudge,
  resolvePlayableLongNoteMode,
  toUILongNoteMode,
  type PendingAutoLongNoteState,
  type TimedManualJudge,
} from './judge-rules.ts';
import { nextLandmineCheckUs, processLandminePassage } from './judge-core-mines.ts';
import { applyJudgeToSummary } from './scoring.ts';
import {
  applyGaugeJudge,
  applyResolvedManualJudge,
  applyTailMissPoor,
  badWindowSeconds,
  isFrozenByReversal,
  applyHCNGaugeTick,
  compareJudgeChannels,
  judgeWindowsFor,
  markInvisibleJudged,
  markScorableJudged,
  noteOwesTailMiss,
  passChargedNote,
  resolveMissDeadlineUs,
  setCombo,
  toJudgeClock,
  isJudgingClosed,
  waitForBlock,
} from './judge-core-score.ts';
import {
  type ActiveLongNoteState,
  type HCNPassingState,
  type JudgeCoreEffectSink,
  type JudgeCoreState,
  type WaitingLaneInput,
} from './judge-core-types.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Judgment-core time steps: long-note holds and tails, HCN ticks, auto-scratch, misses, the instants the mines
 * (`judge-core-mines.ts`) are checked at, and the end-of-play charge.
 */

function markExpiredInvisibleNotes(state: JudgeCoreState, referenceSeconds: number): void {
  const invisibleNotes = state.config.invisibleNotes;
  const horizon = badWindowSeconds(state.config);
  while (state.invisibleExpireCursor < invisibleNotes.length) {
    const invisible = invisibleNotes[state.invisibleExpireCursor]!;
    if (invisible.judged) {
      state.invisibleExpireCursor += 1;
      continue;
    }
    if (referenceSeconds - invisible.seconds <= horizon) {
      break;
    }
    markInvisibleJudged(state, invisible);
    state.invisibleExpireCursor += 1;
  }
}

// ---- auto scratch ---------------------------------------------------------------------------------------------

/** An AUTO SCRATCH judgment due this step: a pending long-note tail (`order` 0) or a scratch note's head (`order` 1). */
interface AutoScratchDue {
  atUs: number;
  channel: string;
  order: 0 | 1;
  pending: PendingAutoLongNoteState | undefined;
  note: TimedPlayableNote | undefined;
}

/**
 * AUTO SCRATCH: the scratch notes whose time has passed, and the auto-played long notes whose tail has, in time order
 * (a tail before a head at the same instant, then channel order), each at its own microsecond.
 */
function applyAutoScratchJudgements(state: JudgeCoreState, referenceSeconds: number, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  const nowUs = toMicroseconds(referenceSeconds);
  for (;;) {
    // Plain records rather than closures, so a frame with nothing due allocates nothing (closures over this frame's
    // arguments would make V8 allocate their context on every call).
    let due: AutoScratchDue[] | undefined;
    for (const pending of state.pendingAutoScratchLongNotes) {
      const atUs = toMicroseconds(pending.endSeconds);
      if (atUs < nowUs) {
        (due ??= []).push({
          atUs,
          channel: pending.note.channel,
          order: 0,
          pending,
          note: undefined,
        });
      }
    }
    if (config.autoScratch) {
      const autoScratchNotes = state.autoScratchNotes;
      for (let index = state.autoScratchCursor; index < autoScratchNotes.length; index += 1) {
        const note = autoScratchNotes[index]!;
        const atUs = toMicroseconds(note.seconds);
        if (atUs >= nowUs) {
          break;
        }
        if (note.judged) {
          continue;
        }
        (due ??= []).push({
          atUs,
          channel: note.channel,
          order: 1,
          pending: undefined,
          note,
        });
      }
    }
    if (due === undefined) {
      break;
    }
    due.sort(
      (left, right) =>
        left.atUs - right.atUs || left.order - right.order || compareJudgeChannels(left.channel, right.channel),
    );
    for (const entry of due) {
      if (entry.pending !== undefined) completeAutoScratchLongNote(state, entry.pending, referenceSeconds, emit);
      else startAutoScratchNote(state, entry.note!, referenceSeconds, emit);
    }
    while (
      state.autoScratchCursor < state.autoScratchNotes.length &&
      state.autoScratchNotes[state.autoScratchCursor]!.judged
    ) {
      state.autoScratchCursor += 1;
    }
  }
}

function startAutoScratchNote(
  state: JudgeCoreState,
  note: TimedPlayableNote,
  referenceSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  if (!markScorableJudged(state, note)) {
    return;
  }
  for (const event of note.soundEvents ?? [note.event])
    emit({ kind: 'sound', source: 'auto-scratch', event, seconds: note.seconds, channel: note.channel });
  if (note.chainSounds)
    emit({ kind: 'chain-sounds', sounds: note.chainSounds, seconds: note.seconds, channel: note.channel });
  notePlugoutLaneJudged(state, note.channel, note);
  const endSeconds = resolveLongNoteEndSeconds(note);
  emit({ kind: 'ui', command: { kind: 'flash-lane', channel: note.channel } });
  // plugout's AUTO SCRATCH only sounds the note: no judgment, combo or gauge, and the note is not counted.
  if (config.ruleset.autoScratchUnjudged === true) return;
  if (typeof note.endBeat === 'number' && Number.isFinite(note.endBeat) && note.endBeat > note.beat) {
    note.visibleUntilBeat = note.endBeat;
    emit({ kind: 'ui', command: { kind: 'hold-lane-until-beat', channel: note.channel, beat: note.endBeat } });
  }
  if (endSeconds !== undefined) {
    emit({
      kind: 'long-note',
      seconds: note.seconds,
      channel: note.channel,
      state: 'start',
      mode: resolveLoggedLongNoteMode(note),
      event: note.event,
      endSeconds,
    });
    insertPendingAutoLongNote(state.pendingAutoScratchLongNotes, note, endSeconds);
    if (longNoteScoresTail(note)) {
      // Charge modes judge the head and the tail separately: auto scratch clears the head now, the tail at the tail
      // (beatoraja's autoplay).
      applyAutoPerfect(state, note, referenceSeconds, emit, true);
    }
    emit({
      kind: 'ui',
      command: {
        kind: 'long-note-start',
        channel: note.channel,
        beat: note.beat,
        mode: toUILongNoteMode(resolvePlayableLongNoteMode(note) ?? 2),
      },
    });
    return;
  }
  applyAutoPerfect(state, note, referenceSeconds, emit);
  emit({ kind: 'poor-trace', action: 'clear', seconds: referenceSeconds });
}

function applyAutoPerfect(
  state: JudgeCoreState,
  note: TimedPlayableNote,
  seconds: number,
  emit: JudgeCoreEffectSink,
  isHead = false,
): void {
  if (isJudgingClosed(state)) {
    return;
  }
  const { channel } = note;
  applyJudgeToSummary(state.summary, 'PERFECT', state.scoreTracker);
  applyGaugeJudge(state, seconds, 'PERFECT', emit);
  state.onJudgment?.({ kind: 'PERFECT', seconds, channel, note, settlesNote: !isHead });
  emit({ kind: 'poor-bga', action: 'clear', seconds });
  setCombo(state, seconds, state.combo + 1, 'judge', emit, 'PERFECT', channel);
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'auto-judge',
      seconds,
      fields: [
        ['result', 'PERFECT'],
        ['channel', channel],
      ],
    });
  }
  emit({ kind: 'judge-combo', judge: 'PERFECT', combo: state.combo, channel });
}

function completeAutoScratchLongNote(
  state: JudgeCoreState,
  pending: PendingAutoLongNoteState,
  referenceSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  const index = state.pendingAutoScratchLongNotes.indexOf(pending);
  if (index < 0) {
    return;
  }
  state.pendingAutoScratchLongNotes.splice(index, 1);
  emit({
    kind: 'long-note',
    seconds: pending.endSeconds,
    channel: pending.note.channel,
    state: 'complete',
    mode: resolveLoggedLongNoteMode(pending.note),
    event: pending.note.event,
    endSeconds: pending.endSeconds,
  });
  if (pending.note.endSoundEvent)
    emit({
      kind: 'sound',
      source: 'long-note-end',
      event: pending.note.endSoundEvent,
      seconds: pending.endSeconds,
      channel: pending.note.channel,
    });
  // The LN's one judgment, or a charge note's tail (its head was cleared at the head).
  applyAutoPerfect(state, pending.note, referenceSeconds, emit);
  // Pair the `hold-lane-until-beat` emitted at the head so the LN-hold timer / lane laser fade out at the tail.
  emit({ kind: 'ui', command: { kind: 'long-note-end', channel: pending.note.channel, outcome: 'complete' } });
  emit({ kind: 'ui', command: { kind: 'release-lane', channel: pending.note.channel } });
}

// ---- misses ---------------------------------------------------------------------------------------------------

/** The microsecond past which a note is settled without a press: its miss deadline, or a judged FREE ZONE's due time. */
function resolveScorableDeadlineUs(state: JudgeCoreState, note: TimedPlayableNote): number {
  const zone = note.zone === undefined ? undefined : state.judgedZoneByNote?.get(note);
  return zone === undefined ? resolveMissDeadlineUs(state.config, note) : resolveJudgedZoneDueUs(zone);
}

function applyExpiredScorableJudgements(
  state: JudgeCoreState,
  referenceSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  const scorableNotes = config.scorableNotes;
  const nowUs = toMicroseconds(referenceSeconds);
  // Every note past its own deadline, whatever lane it is on (the deadlines differ by lane and by `#EXRANK`), missed in
  // time order and, at one instant, in channel order.
  // Allocated only once a note falls due: most frames miss nothing.
  let due: Array<{ atUs: number; note: TimedPlayableNote }> | undefined;
  for (let index = state.scorableMissCursor; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (toMicroseconds(note.seconds) >= nowUs) {
      break;
    }
    if (note.judged) {
      continue;
    }
    const deadlineUs = resolveScorableDeadlineUs(state, note);
    if (deadlineUs < nowUs) {
      (due ??= []).push({ atUs: deadlineUs, note });
    }
  }
  if (due !== undefined) {
    applyMissedScorableNotes(state, due, referenceSeconds, emit);
  }
  while (state.scorableMissCursor < scorableNotes.length && scorableNotes[state.scorableMissCursor]!.judged) {
    state.scorableMissCursor += 1;
  }
}

/** Misses the notes past their deadline, in time order and, at one instant, in channel order. */
function applyMissedScorableNotes(
  state: JudgeCoreState,
  due: Array<{ atUs: number; note: TimedPlayableNote }>,
  referenceSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  due.sort((left, right) => left.atUs - right.atUs || compareJudgeChannels(left.note.channel, right.note.channel));
  for (const { atUs, note } of due) {
    // A judged FREE ZONE somebody pressed is judged here; one nobody pressed is missed like any note.
    if (note.zone !== undefined && settlePressedJudgedZone(state, note, referenceSeconds, emit)) {
      continue;
    }
    if (!markScorableJudged(state, note)) {
      continue;
    }
    startHCNPassing(state, note, atUs, emit);
    if (typeof note.endBeat === 'number' && Number.isFinite(note.endBeat) && note.endBeat > note.beat) {
      note.visibleUntilBeat = note.endBeat;
    }
    const owesTailMiss = noteOwesTailMiss(config.ruleset, note);
    // A note that drew its one miss before goes by without another. The tail of a charge note is still to be missed.
    const charged = note.missDeltaMs !== undefined;
    if (charged) passChargedNote(state, note, emit);
    if (isJudgingClosed(state) || (charged && !owesTailMiss)) {
      continue;
    }
    applyJudgeToSummary(state.summary, 'POOR', state.scoreTracker);
    applyGaugeJudge(state, referenceSeconds, 'POOR', emit, 'miss');
    state.onJudgment?.({
      kind: 'POOR',
      seconds: referenceSeconds,
      channel: note.channel,
      note,
      settlesNote: true,
    });
    emit({ kind: 'poor-bga', action: 'trigger', seconds: referenceSeconds });
    if (!state.config.omitTraceEffects) {
      emit({
        kind: 'trace',
        name: 'judge',
        seconds: referenceSeconds,
        fields: [
          ['result', 'POOR'],
          ['channel', note.channel],
          ['deltaMs', Math.round((referenceSeconds - note.seconds) * 1000)],
          ['reason', 'miss'],
        ],
      });
    }
    emit({ kind: 'poor-trace', action: 'trigger', seconds: referenceSeconds });
    setCombo(state, referenceSeconds, 0, 'miss', emit, 'POOR', note.channel);
    // Miss-without-press: positive `signedDeltaMs` because the deadline passed without an input — the "late" band.
    emit({
      kind: 'judge-combo',
      judge: 'POOR',
      combo: state.combo,
      channel: note.channel,
      signedDeltaMs: (referenceSeconds - note.seconds) * 1000,
    });
    if (owesTailMiss && !charged) {
      applyTailMissPoor(state, note, referenceSeconds, emit);
      if (!state.config.omitTraceEffects) {
        emit({
          kind: 'trace',
          name: 'judge',
          seconds: referenceSeconds,
          fields: [
            ['result', 'POOR'],
            ['channel', note.channel],
            ['reason', 'charge-tail-miss'],
          ],
        });
      }
    }
  }
}

// ---- long notes -----------------------------------------------------------------------------------------------

/**
 * Whether an LN let go early for a GOOD or better waits for its tail ({@link RulesetConfig.lnReleaseWaitsForTail}). One
 * whose tail an LR2 reversal keeps the judge from reaching settles at the release, as beatoraja has no such clock.
 */
export function lnReleaseWaitsForTail(config: JudgeCoreState['config'], hold: ActiveLongNoteState): boolean {
  return (
    config.ruleset.lnReleaseWaitsForTail === true &&
    hold.freeRelease !== true &&
    !isFrozenByReversal(config, toMicroseconds(hold.endSeconds))
  );
}

/** What an LN let go at `releaseSeconds`, before its tail, is judged; an HLN keeps its head's judgment. */
function earlyReleaseJudge(
  config: JudgeCoreState['config'],
  channel: string,
  hold: ActiveLongNoteState,
  releaseSeconds: number,
): TimedManualJudge {
  if (hold.freeRelease === true) return hold.headJudge;
  return resolveLongNoteEarlyReleaseJudge(
    config.ruleset,
    hold.headJudge,
    judgeDeltaMs(hold.endSeconds, releaseSeconds),
    judgeWindowsFor(config, channel, releaseSeconds, true),
  );
}

export function finalizeActiveLongNote(
  state: JudgeCoreState,
  channel: string,
  judge: TimedManualJudge,
  atSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  const hold = state.activeLongNotes.get(channel);
  const heldNote = hold?.note;
  // LN settles at its tail while held, or on release. CN/HCN require a release; a missed tail stays silent.
  if (heldNote?.endSoundEvent && (hold?.mode === 1 || state.longHoldReleaseSeconds.has(channel)))
    emit({ kind: 'sound', source: 'long-note-end', event: heldNote.endSoundEvent, seconds: atSeconds, channel });
  let passing = state.hcnPassing.get(channel);
  while (passing !== undefined && passing.note !== heldNote) {
    passing = passing.next;
  }
  if (passing !== undefined && hold?.freeRelease !== true && isGoodOrBetter(judge.kind)) {
    // A Hell Charge tail released at GOOD or better keeps its lane gaining until the tail passes. An HLN has no tail
    // judgment: once let go it gains only while a key is down.
    passing.tailGood = true;
  }
  if (hold !== undefined) keepJudgedTail(state.config.conditional, hold.note);
  state.activeLongNotes.delete(channel);
  state.longNoteSettleMs.delete(channel);
  state.longHoldReleaseSeconds.delete(channel);
  if (passing !== undefined) {
    setHCNGaining(state, channel, toMicroseconds(atSeconds), emit);
  }
  // Pair the head's `hold-lane-until-beat` so the renderer fades the LN-hold timer and lane laser out right here.
  emit({
    kind: 'ui',
    command: {
      kind: 'long-note-end',
      channel,
      outcome: judge.kind === 'BAD' || judge.kind === 'POOR' ? 'dropped' : 'complete',
    },
  });
  emit({ kind: 'ui', command: { kind: 'release-lane', channel } });
  if (heldNote !== undefined)
    applyResolvedManualJudge(state, channel, judge, atSeconds, emit, { note: heldNote, longNote: true });
}

// ---- Hell Charge gauge ticks -----------------------------------------------------------------------------------

/**
 * The microsecond the gauge ticks of Hell Charge notes have run to at `atUs`. They stop with LR2's event pump at a
 * negative-BPM reversal, as misses and mines do: a key event past it changes what a lane does, but nothing ticks.
 */
function toHCNTickUs(config: JudgeCoreState['config'], atUs: number): number {
  return config.reversalSeconds === undefined ? atUs : Math.min(atUs, toMicroseconds(config.reversalSeconds));
}

function isGoodOrBetter(kind: TimedManualJudge['kind']): boolean {
  return kind === 'PERFECT' || kind === 'GREAT' || kind === 'GOOD';
}

/**
 * Starts the gauge ticks of a Hell Charge note whose head was just judged at `judgedUs` (pressed, or missed at its
 * deadline): they run from the later of the head and that instant until the tail passes. AUTO SCRATCH lanes have
 * none.
 */
export function startHCNPassing(
  state: JudgeCoreState,
  note: TimedPlayableNote,
  judgedUs: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  const endSeconds = resolveLongNoteEndSeconds(note);
  if (endSeconds === undefined || !hasHellChargeTicks(resolvePlayableLongNoteMode(note))) {
    return;
  }
  if (config.autoScratch && (config.autoScratchChannels ?? config.scratchChannels).has(note.channel)) {
    return;
  }
  for (let passing = state.hcnPassing.get(note.channel); passing !== undefined; passing = passing.next) {
    if (passing.note === note) {
      return;
    }
  }
  const startUs = Math.max(toMicroseconds(note.seconds), toHCNTickUs(config, judgedUs));
  const counter = new HCNTickCounter(startUs);
  const gaining = isLaneDown(state, note.channel);
  counter.setGaining(gaining, startUs, () => undefined);
  const passing: HCNPassingState = { note, endUs: toMicroseconds(endSeconds), counter, tailGood: false };
  const chain = addHCNPassing(state.hcnPassing.get(note.channel), passing, startUs);
  if (chain !== undefined) {
    state.hcnPassing.set(note.channel, chain);
  }
  reportHCNGaining(passing, gaining, emit);
}

/**
 * Tells the UI that a passing Hell Charge note switched between gaining and draining (`hell-charge` command), once per
 * switch. The judge core alone sends it, from its own state, so a replay sends what the play did.
 */
function reportHCNGaining(passing: HCNPassingState, gaining: boolean, emit: JudgeCoreEffectSink): void {
  const reported = gaining ? 'gaining' : 'draining';
  if (passing.reported === reported) return;
  passing.reported = reported;
  emit({
    kind: 'ui',
    command: { kind: 'hell-charge', channel: passing.note.channel, beat: passing.note.beat, state: reported },
  });
}

/** Re-reads whether a lane with a passing Hell Charge note gains (a key on it is down, or its tail went well). */
export function setHCNGaining(
  state: JudgeCoreState,
  channel: string,
  eventUs: number,
  emit: JudgeCoreEffectSink,
): void {
  const atUs = toHCNTickUs(state.config, eventUs);
  for (let passing = state.hcnPassing.get(channel); passing !== undefined; passing = passing.next) {
    const gaining = passing.tailGood || isLaneDown(state, channel);
    passing.counter.setGaining(gaining, Math.min(atUs, passing.endUs), (gain, tickUs) =>
      applyHCNGaugeTick(state, tickUs / 1e6, gain, emit),
    );
    // Past its tail a note no longer gains or drains: the next advance reports it passed.
    if (atUs < passing.endUs) reportHCNGaining(passing, gaining, emit);
  }
}

function isLaneDown(state: JudgeCoreState, channel: string): boolean {
  return (state.laneHolds.get(channel)?.activeTokens.size ?? 0) > 0;
}

/**
 * Runs every passing Hell Charge note's ticks up to `nowUs` (channel order, then tail order), and ends those whose tail
 * has passed. A lane option can put one inside another on a lane: each ticks at its own instants.
 */
function advanceHCNPassing(state: JudgeCoreState, nowUs: number, emit: JudgeCoreEffectSink): void {
  if (state.hcnPassing.size === 0) {
    return;
  }
  const passings = [...state.hcnPassing.entries()].sort(([left], [right]) => compareJudgeChannels(left, right));
  for (const [channel, first] of passings) {
    let head: HCNPassingState | undefined = first;
    let previous: HCNPassingState | undefined;
    for (let passing: HCNPassingState | undefined = first; passing !== undefined; passing = passing.next) {
      passing.counter.advance(Math.min(nowUs, passing.endUs), (gain, tickUs) =>
        applyHCNGaugeTick(state, tickUs / 1e6, gain, emit),
      );
      if (nowUs <= passing.endUs) {
        previous = passing;
        continue;
      }
      emit({ kind: 'ui', command: { kind: 'hell-charge', channel, beat: passing.note.beat, state: 'passed' } });
      if (previous === undefined) head = passing.next;
      else previous.next = passing.next;
    }
    if (head === undefined) state.hcnPassing.delete(channel);
    else state.hcnPassing.set(channel, head);
  }
}

/** The microsecond past which a charge tail still held is a missed POOR: the tail's late window closes there. */
function resolveChargeTailDeadlineUs(state: JudgeCoreState, channel: string, hold: ActiveLongNoteState): number {
  return (
    toMicroseconds(hold.endSeconds) +
    judgeWindowLateReachUs(judgeWindowsFor(state.config, channel, hold.endSeconds, true))
  );
}

/**
 * Whether the tail's late window closes while the release at `releasedSeconds` on the judge clock waits out the margin.
 * beatoraja then misses the tail as one still held ("CN end poor"), and the release judges nothing. The margin outlasts
 * the window only where the window is narrow, as under HELLJUDGE.
 */
function isTailMissedInMargin(
  state: JudgeCoreState,
  channel: string,
  hold: ActiveLongNoteState,
  releasedSeconds: number,
): boolean {
  if (state.longNoteSettleMs.get(channel) === Number.NEGATIVE_INFINITY) return false;
  const { note, scratch } = state.config.ruleset.longNoteReleaseMarginUs;
  const marginUs = state.config.scratchChannels.has(channel) ? scratch : note;
  return resolveChargeTailDeadlineUs(state, channel, hold) < toMicroseconds(releasedSeconds) + marginUs;
}

/**
 * The judgment a long note's tail contributes. Charge modes already scored the head on the press, so the tail is its
 * own judgment; LN mode defers both and resolves them into the worse of the two.
 */
function resolveLongNoteTailJudge(hold: ActiveLongNoteState, tail: TimedManualJudge): TimedManualJudge {
  return hold.headScored ? tail : combineLongNoteJudges(hold.headJudge, tail);
}

function stopLongNoteSound(
  hold: ActiveLongNoteState,
  channel: string,
  nowSec: number,
  state: 'release' | 'break',
  emit: JudgeCoreEffectSink,
): void {
  emit({
    kind: 'long-note',
    seconds: nowSec,
    channel,
    state,
    mode: hold.mode,
    event: hold.note.event,
    endSeconds: hold.endSeconds,
  });
  emit({
    kind: 'stop-sound',
    channel,
    seconds: nowSec,
    reason: state === 'release' ? 'long-note-release' : 'long-note-break',
    event: hold.note.event,
  });
  hold.audioStopped = true;
}

/** The judgment of a charge tail let go at `releasedSeconds` on the judge clock. */
function judgeReleasedTail(
  config: JudgeCoreState['config'],
  channel: string,
  hold: ActiveLongNoteState,
  releasedSeconds: number,
): TimedManualJudge {
  const released = resolveManualTimedJudge(
    judgeDeltaMs(hold.endSeconds, releasedSeconds),
    judgeWindowsFor(config, channel, releasedSeconds, true),
  );
  // plugout: a release before the tail's windows is a BAD ("RELASE TOO FAST"), not a missed POOR. One past an LR2
  // reversal is early on the mirrored clock, though the tail's own time has passed.
  const earlyRelease = config.ruleset.heldChargeTail?.earlyRelease;
  return resolveLongNoteTailJudge(
    hold,
    earlyRelease !== undefined && released.kind === 'POOR' && released.signedDeltaMs < 0
      ? { ...released, kind: earlyRelease }
      : released,
  );
}

const NO_ACTIVE_LONG_NOTES: readonly (readonly [string, ActiveLongNoteState])[] = [];

/**
 * The chart microsecond of `ms`, a time on the judge's millisecond clock. The end of a release margin is compared by it,
 * as in the replay: in milliseconds, a rounding error can put a press at that very instant past it.
 */
function toSettleUs(config: Pick<JudgeCoreState['config'], 'judgeMsPerChartSecond'>, ms: number): number {
  return toMicroseconds(ms / config.judgeMsPerChartSecond);
}

/** Resolves the long notes that were let go, or whose tail has passed. */
function settleHeldLongNotes(state: JudgeCoreState, nowSec: number, nowMs: number, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  // Holds are judged on the judge clock: past an LR2 reversal it is the mirrored `t' = 2R - now`, which never reaches
  // a tail beyond R — a hold spanning the reversal stays open while held and BADs on release, as in LR2
  // (`LR2f.cpp:7613-7616`). Judgments, logs and UI cues keep the true clock.
  const judgeSec = toJudgeClock(config, nowSec);
  const judgeUs = toMicroseconds(judgeSec);
  // Tails reached at one instant settle in channel order.
  // Snapshot only while a long note is held: most frames hold none.
  const holds =
    state.activeLongNotes.size === 0
      ? NO_ACTIVE_LONG_NOTES
      : [...state.activeLongNotes.entries()].sort(([left], [right]) => compareJudgeChannels(left, right));
  for (const [channel, hold] of holds) {
    // A long note is held while its lane is down, and while a let-go one waits out the ruleset's release margin.
    const settleMs = state.heldChannels.has(channel) ? undefined : state.longNoteSettleMs.get(channel);
    const isHolding =
      state.heldChannels.has(channel) ||
      (settleMs !== undefined && toSettleUs(config, nowMs) <= toSettleUs(config, settleMs));
    // The tail is judged against the release instant when there was one — a frame can be hundreds of chart
    // milliseconds wide at high `speed`, and quantizing to it would turn a clean release into a GOOD.
    const releaseSeconds = state.longHoldReleaseSeconds.get(channel);
    const tailJudgeSeconds = releaseSeconds === undefined ? judgeSec : toJudgeClock(config, releaseSeconds);
    // When the tail resolves on the true clock (the release instant, or this step).
    const tailAtSeconds = releaseSeconds ?? nowSec;
    if (hold.mode === 1 && !isHolding && judgeDeltaUs(hold.endSeconds, tailJudgeSeconds) > 0) {
      if (!hold.audioStopped) {
        stopLongNoteSound(hold, channel, nowSec, 'release', emit);
      }
      // Let go before the tail: the ruleset decides whether that is a BAD or keeps (or worsens) the head judgment.
      finalizeActiveLongNote(
        state,
        channel,
        earlyReleaseJudge(config, channel, hold, tailJudgeSeconds),
        tailAtSeconds,
        emit,
      );
      continue;
    }
    // A tail at the reversal itself is frozen with the pump like a note there: the clock runs a frame past it before the
    // reversal takes effect, which must not complete a hold.
    if (isHolding && isFrozenByReversal(config, toMicroseconds(hold.endSeconds))) continue;
    // A tail settles once time has moved past it (whole microseconds, like every timed judgment), and an LN let go at the
    // tail itself settles there: a release settles its long note at once, so the next press is free.
    const tailUs = toMicroseconds(hold.endSeconds);
    if (judgeUs > tailUs || (hold.mode === 1 && !isHolding && judgeUs === tailUs)) {
      const heldTail = config.ruleset.heldChargeTail;
      if (
        heldTail !== undefined &&
        isChargeLongNoteMode(hold.mode) &&
        isHolding &&
        config.scratchChannels.has(channel)
      ) {
        // plugout: a scratch still held reaches its tail as a PGREAT, without a release (0x440d75).
        emit({
          kind: 'long-note',
          seconds: nowSec,
          channel,
          state: 'complete',
          mode: hold.mode,
          event: hold.note.event,
          endSeconds: hold.endSeconds,
        });
        finalizeActiveLongNote(
          state,
          channel,
          resolveLongNoteTailJudge(hold, { kind: 'PERFECT', signedDeltaMs: 0 }),
          nowSec,
          emit,
        );
        continue;
      }
      if (
        isChargeLongNoteMode(hold.mode) &&
        (isHolding || hold.backSpinScratch === true) &&
        judgeUs <= resolveChargeTailDeadlineUs(state, channel, hold)
      ) {
        // Charge modes judge the tail on the RELEASE. Still holding past the tail is not yet a judgment — the player
        // has until the tail's late window closes to let go.
        continue;
      }
      if (hold.mode === 1) {
        emit({
          kind: 'long-note',
          seconds: nowSec,
          channel,
          state: 'complete',
          mode: hold.mode,
          event: hold.note.event,
          endSeconds: hold.endSeconds,
        });
        // Let go before the tail and not pressed again: the release judges it.
        const judge =
          releaseSeconds !== undefined &&
          judgeDeltaUs(hold.endSeconds, tailJudgeSeconds) > 0 &&
          lnReleaseWaitsForTail(config, hold)
            ? {
                kind: earlyReleaseJudge(config, channel, hold, tailJudgeSeconds).kind,
                signedDeltaMs: judgeDeltaMs(hold.endSeconds, tailJudgeSeconds),
              }
            : hold.headJudge;
        finalizeActiveLongNote(state, channel, judge, nowSec, emit);
        continue;
      }
      emit({
        kind: 'long-note',
        seconds: nowSec,
        channel,
        state: 'complete',
        mode: hold.mode,
        event: hold.note.event,
        endSeconds: hold.endSeconds,
      });
      // A charge tail that was never let go is a missed POOR, whether the hold broke (HCN) or ran past the tail's late
      // window: only a release is judged against the windows (beatoraja's `CN end poor`). A back-spin scratch's tail
      // that was never spun back is missed the same way, held or not.
      // plugout: a key held past its tail's late window is a BAD, not a missed POOR (0x440d75).
      const isMissed =
        isChargeLongNoteMode(hold.mode) &&
        (releaseSeconds === undefined || isTailMissedInMargin(state, channel, hold, tailJudgeSeconds));
      const finalJudge = isMissed
        ? resolveLongNoteTailJudge(hold, {
            kind: heldTail !== undefined ? heldTail.note : 'POOR',
            signedDeltaMs: (resolveChargeTailDeadlineUs(state, channel, hold) - tailUs) / 1000,
            ...(heldTail === undefined ? { untimed: true as const } : {}),
          })
        : judgeReleasedTail(config, channel, hold, tailJudgeSeconds);
      finalizeActiveLongNote(state, channel, finalJudge, isMissed ? nowSec : tailAtSeconds, emit);
      continue;
    }

    // A back-spin scratch's tail waits for the reverse spin (`judgeBackSpinScratchTail`): letting go settles nothing,
    // unless the release ended it (beatoraja's early POOR release, which records the release instant).
    if (
      isChargeLongNoteMode(hold.mode) &&
      !isHolding &&
      (hold.backSpinScratch !== true || releaseSeconds !== undefined)
    ) {
      if (!hold.audioStopped) {
        stopLongNoteSound(hold, channel, nowSec, 'release', emit);
      }
      finalizeActiveLongNote(
        state,
        channel,
        judgeReleasedTail(config, channel, hold, tailJudgeSeconds),
        tailAtSeconds,
        emit,
      );
    }
  }
}

/**
 * Resolves the held long notes that fell due before `nowSec`, each at its own instant. A
 * head pressed after its tail passed leaves one behind, and so do the presses that waited for a `#CONDITIONAL` block:
 * all of them are judged at the block.
 */
export function settleOverdueLongNotes(state: JudgeCoreState, nowSec: number, emit: JudgeCoreEffectSink): void {
  if (state.activeLongNotes.size === 0) return;
  const nowUs = toMicroseconds(nowSec);
  for (let dueUs = nextLongNoteUs(state, Number.NEGATIVE_INFINITY); dueUs < nowUs;) {
    const stepSec = (dueUs + 1) / 1e6;
    settleHeldLongNotes(state, stepSec, stepSec * state.config.judgeMsPerChartSecond, emit);
    dueUs = nextLongNoteUs(state, dueUs + 1);
  }
}

/**
 * Leaves `input`, made at chart second `atSec`, waiting for the next `#CONDITIONAL` block (`waitForBlock`). The long
 * notes the inputs before it hold settle first if they fell due before `atSec`, as on a chart without the block.
 */
export function waitToJudge(state: JudgeCoreState, atSec: number, input: WaitingLaneInput): void {
  waitForBlock(state, {
    ...input,
    judge: (emit) => {
      settleOverdueLongNotes(state, atSec, emit);
      input.judge(emit);
    },
  });
}

/**
 * One judgment step at a single chart instant: long-note hold / tail resolution, auto-scratch, misses, mines and
 * invisible-note expiry.
 */
export function advanceJudgeState(
  state: JudgeCoreState,
  nowSec: number,
  nowMs: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  state.advancedThroughSeconds = Math.max(state.advancedThroughSeconds, nowSec);
  advanceJudgeConditionalBlocks(state, nowSec, emit);
  advancePlugoutHiddenSounds(state, nowSec);

  settleOverdueLongNotes(state, nowSec, emit);
  settleHeldLongNotes(state, nowSec, nowMs, emit);
  advanceHCNPassing(state, toHCNTickUs(config, toMicroseconds(nowSec)), emit);

  // Clamped to the reversal: notes whose miss deadline falls before it are still missed on time, while everything past
  // it stays unjudged forever — matching LR2's frozen judge pump.
  // Each is due only once time has moved past it, so a sweep to the reversal itself leaves what stands there.
  const sweptToSec = Math.min(nowSec, config.reversalSeconds ?? Number.POSITIVE_INFINITY);
  applyAutoScratchJudgements(state, sweptToSec, emit);
  applyExpiredScorableJudgements(state, sweptToSec, emit);
  retireZoneInnerNotes(state, sweptToSec, emit);

  processLandminePassage(state, nowSec, emit);
  markExpiredInvisibleNotes(state, nowSec);
  retireDummyNotes(config.dummyNotes, nowSec);
}

/** The earliest microsecond, at or after `afterUs`, at which a held long note falls due. `Infinity` when none does. */
function nextLongNoteUs(state: JudgeCoreState, afterUs: number): number {
  const { config } = state;
  const reversalUs =
    config.reversalSeconds === undefined ? Number.POSITIVE_INFINITY : toMicroseconds(config.reversalSeconds);
  let next = Number.POSITIVE_INFINITY;
  const consider = (atUs: number): void => {
    if (atUs >= afterUs && atUs < next) {
      next = atUs;
    }
  };
  for (const [channel, hold] of state.activeLongNotes) {
    const settleMs = state.longNoteSettleMs.get(channel);
    if (!state.heldChannels.has(channel) && settleMs !== undefined && Number.isFinite(settleMs)) {
      consider(toSettleUs(config, settleMs));
    }
    if (toMicroseconds(hold.endSeconds) >= reversalUs) {
      // The mirrored judge clock never reaches a tail past the LR2 reversal.
      continue;
    }
    if (isChargeLongNoteMode(hold.mode)) {
      // Passing a charge tail settles nothing but plugout's held scratch: the release judges it, until its late window
      // closes.
      if (config.ruleset.heldChargeTail !== undefined && config.scratchChannels.has(channel)) {
        consider(toMicroseconds(hold.endSeconds));
      }
      consider(resolveChargeTailDeadlineUs(state, channel, hold));
    } else {
      consider(toMicroseconds(hold.endSeconds));
    }
  }
  return next;
}

/**
 * The earliest microsecond, at or after `afterUs`, at which a timed judgment falls due: a long-note tail, a charge
 * tail's late window or a release waiting to settle, an AUTO SCRATCH note or tail, a miss deadline, a mine check. A
 * judgment falls due once time has moved past its microsecond, so a replay that steps to the microsecond after each
 * settles one instant per step. `Infinity` when nothing is pending.
 */
export function nextTimedJudgmentUs(state: JudgeCoreState, afterUs: number): number {
  const { config } = state;
  const reversalUs =
    config.reversalSeconds === undefined ? Number.POSITIVE_INFINITY : toMicroseconds(config.reversalSeconds);
  let next = nextLongNoteUs(state, afterUs);
  const consider = (atUs: number): void => {
    if (atUs >= afterUs && atUs < next) {
      next = atUs;
    }
  };
  for (const first of state.hcnPassing.values()) {
    for (let passing: HCNPassingState | undefined = first; passing !== undefined; passing = passing.next) {
      const nextUs = Math.min(passing.counter.nextTickUs(), passing.endUs);
      if (nextUs < reversalUs) consider(nextUs);
    }
  }
  // The next `#CONDITIONAL` block is evaluated there, before the notes it switches come into reach.
  const nextBlockSeconds = nextConditionalSeconds(config.conditional, state.conditionalCursor);
  if (nextBlockSeconds !== undefined) consider(toMicroseconds(nextBlockSeconds) - 1);
  for (const pending of state.pendingAutoScratchLongNotes) {
    if (toMicroseconds(pending.endSeconds) < reversalUs) consider(toMicroseconds(pending.endSeconds));
  }
  if (config.autoScratch) {
    for (let index = state.autoScratchCursor; index < state.autoScratchNotes.length; index += 1) {
      const note = state.autoScratchNotes[index]!;
      if (!note.judged && toMicroseconds(note.seconds) >= afterUs) {
        if (toMicroseconds(note.seconds) < reversalUs) consider(toMicroseconds(note.seconds));
        break;
      }
    }
  }
  const scorableNotes = config.scorableNotes;
  for (let index = state.scorableMissCursor; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (toMicroseconds(note.seconds) > next) {
      break;
    }
    if (note.judged) {
      continue;
    }
    const deadlineUs = resolveScorableDeadlineUs(state, note);
    // A press that hits the last inner note of a judged zone past its end leaves the zone overdue: it is judged there.
    if (deadlineUs < reversalUs) consider(note.zone === undefined ? deadlineUs : Math.max(deadlineUs, afterUs));
  }
  return nextLandmineCheckUs(state, afterUs, next, reversalUs);
}

/**
 * Settles the timed judgments due after `afterUs` and through `throughUs`, one instant per step, in time order, and
 * keeps the step of the last one for the key events delivered after it ({@link JudgeCoreState.settledThroughSeconds}).
 */
function settleTimedJudgments(
  state: JudgeCoreState,
  afterUs: number,
  throughUs: number,
  emit: JudgeCoreEffectSink,
): void {
  // The first step also takes what was due before `afterUs`: a long note whose head was pressed after its tail passed.
  let dueUs = nextTimedJudgmentUs(state, Number.NEGATIVE_INFINITY);
  for (let judgedThroughUs = afterUs; ;) {
    const stepUs = Math.max(dueUs, judgedThroughUs) + 1;
    if (!Number.isFinite(stepUs)) return;
    // The caller's closing advance settles an overdue judgment that has no step of its own left.
    if (stepUs <= throughUs || dueUs < judgedThroughUs) state.settledThroughSeconds = stepUs / 1e6;
    if (stepUs > throughUs) return;
    const stepSec = stepUs / 1e6;
    advanceJudgeState(state, stepSec, stepSec * state.config.judgeMsPerChartSecond, emit);
    judgedThroughUs = stepUs;
    dueUs = nextTimedJudgmentUs(state, judgedThroughUs);
  }
}

/**
 * Advances a live play's judge state to `nowSec`, settling every timed judgment due on the way at its own instant, as a
 * replay of the play does (`advanceJudgeCoreReplay`). A frame can hold several of them, and their order is part of the
 * result: the gauge clamps at its bounds, so a Hell Charge gain before a miss is not the same as one after it.
 */
export function advanceJudgeStateThrough(
  state: JudgeCoreState,
  nowSec: number,
  nowMs: number,
  emit: JudgeCoreEffectSink,
): void {
  settleTimedJudgments(state, toMicroseconds(state.advancedThroughSeconds), toMicroseconds(nowSec), emit);
  advanceJudgeState(state, nowSec, nowMs, emit);
}

/**
 * Safety net for notes the per-step sweep never reached (an audio tail that outran the loop, a hold still open at the
 * end). Counted from the notes themselves rather than from `summary.total`: the total is the ruleset's EX-SCORE
 * denominator, and under That-Which-Must-Not-Be-Named a missed charge note owes only ONE judgment even though it counts for two.
 */
export function finishJudgeState(state: JudgeCoreState, totalSeconds: number, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  if (isJudgingClosed(state)) {
    // A play that ended on failure leaves the rest of the chart unjudged; no end-of-play rule applies.
    return;
  }
  const { ruleset, reversalSeconds } = config;
  // Settle every timed judgment still pending — misses, tails, AUTO SCRATCH, mines, Hell Charge ticks — each at its
  // own instant.
  settleTimedJudgments(state, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, emit);
  let missingCount = 0;
  // Notes the LR2 negative-BPM reversal left unreachable (#134). LR2 never misses them — its mirrored judge clock
  // recedes before their deadline — and zeroes HP when the play ends with them outstanding.
  let outstandingPastReversal = false;
  for (const note of config.scorableNotes) {
    if (note.judged) {
      continue;
    }
    note.judged = true;
    if (isFrozenByReversal(config, resolveMissDeadlineUs(config, note))) {
      outstandingPastReversal = true;
      continue;
    }
    if (note.missDeltaMs !== undefined) passChargedNote(state, note, emit);
    else missingCount += 1;
    if (noteOwesTailMiss(ruleset, note)) {
      missingCount += 1;
    }
  }
  if (reversalSeconds !== undefined && state.pendingAutoScratchLongNotes.length > 0) {
    // An AUTO SCRATCH long note whose tail lies past the reversal is never cleared either.
    outstandingPastReversal = true;
  }
  for (const hold of state.activeLongNotes.values()) {
    if (reversalSeconds !== undefined) {
      // A hold still open at the end of a reversed run spans the reversal: the mirrored clock never reaches its tail,
      // so LR2 never judges it.
      outstandingPastReversal = true;
      continue;
    }
    // The head already scored; only the unresolved tail is outstanding.
    if (hold.headScored) {
      missingCount += 1;
    }
  }
  state.activeLongNotes.clear();
  if (missingCount > 0) {
    chargeRemainingNotes(state, totalSeconds, missingCount, emit);
  }
  if (outstandingPastReversal) {
    // LR2 sets HP = 0 when a play ends with notes unjudged (OpenLR2 `LR2f.cpp:12980-12982`, LR2body.exe 0x42c525), so
    // a reversed run that leaves notes behind is always FAILED.
    drainGaugeAtReversalEnd(state, totalSeconds, emit);
  }
}

/** Empties the gauge at the end of a reversed run with notes outstanding (see {@link finishJudgeState}). */
function drainGaugeAtReversalEnd(state: JudgeCoreState, totalSeconds: number, emit: JudgeCoreEffectSink): void {
  state.drainGaugeToZero();
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'gauge',
      seconds: totalSeconds,
      fields: [
        ['value', 0],
        ['reason', 'notes-outstanding-past-reversal'],
      ],
    });
  }
  emit({ kind: 'frame', seconds: totalSeconds });
}

function chargeRemainingNotes(
  state: JudgeCoreState,
  totalSeconds: number,
  missingCount: number,
  emit: JudgeCoreEffectSink,
): void {
  for (let index = 0; index < missingCount; index += 1) {
    applyJudgeToSummary(state.summary, 'POOR', state.scoreTracker);
    applyGaugeJudge(state, totalSeconds, 'POOR', emit, 'remaining-notes');
  }
  emit({ kind: 'poor-bga', action: 'trigger', seconds: totalSeconds });
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'judge',
      seconds: totalSeconds,
      fields: [
        ['result', 'POOR'],
        ['reason', 'remaining-notes'],
        ['count', missingCount],
      ],
    });
  }
  emit({ kind: 'poor-trace', action: 'trigger', seconds: totalSeconds });
  setCombo(state, totalSeconds, 0, 'remaining-notes', emit, 'POOR');
  emit({ kind: 'judge-combo', judge: 'POOR', combo: state.combo, poor: 'remaining' });
  emit({ kind: 'frame', seconds: totalSeconds });
}
