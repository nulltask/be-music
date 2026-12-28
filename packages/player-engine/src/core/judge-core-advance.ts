import { retireDummyNotes } from './dummy-notes.ts';
import {
  awaitsConditionalBlock,
  keepJudgedTail,
  nextConditionalBlock,
  nextConditionalSeconds,
} from './conditional-play.ts';
import { advanceJudgeConditionalBlocks } from './judge-core-conditional.ts';
import { resolveJudgedZoneDueUs, retireZoneInnerNotes, settlePressedJudgedZone } from './judge-core-zone.ts';
import type { BeMusicEvent } from '@be-music/chart-source';
import { advancePlugoutHiddenSounds, notePlugoutLaneJudged } from './plugout-lane-sound.ts';
import { lowerBoundBySeconds } from '../judging.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { judgeWindowLateReachUs } from '../ruleset/judge.ts';
import { addHCNPassing, hasHellChargeTicks, HCNTickCounter, isChargeLongNoteMode } from '../ruleset/long-note.ts';
import {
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
import { resolveLandmineGaugeEffect } from './landmine.ts';
import { applyJudgeToSummary } from './scoring.ts';
import {
  applyGaugeDelta,
  applyGaugeJudge,
  applyResolvedManualJudge,
  applyTailMissPoor,
  badWindowSeconds,
  clampToReversal,
  applyHCNGaugeTick,
  compareJudgeChannels,
  judgeWindowsFor,
  markInvisibleJudged,
  markLandmineJudged,
  markScorableJudged,
  noteOwesTailMiss,
  resolveMissDeadlineSeconds,
  resolveMissDeadlineUs,
  setCombo,
  toJudgeClock,
  toJudgeUs,
  windowTablesAt,
  isJudgingClosed,
} from './judge-core-score.ts';
import {
  type ActiveLongNoteState,
  type HCNPassingState,
  type JudgeCoreEffectSink,
  type JudgeCoreState,
  LANDMINE_EXPLOSION_SAMPLE_KEY,
} from './judge-core-types.ts';
import { createLaneHoldHistory, type LaneHoldHistory, wasLaneDownAt } from './lane-hold.ts';

/**
 * Judgment-core time steps: long-note holds and tails, HCN ticks, mines, auto-scratch, misses
 * and the end-of-play charge.
 */

// ---- mines ----------------------------------------------------------------------------------------------------

/** The press / release history of `channel`, created on first use. */
export function laneHoldHistory(state: JudgeCoreState, channel: string): LaneHoldHistory {
  let history = state.laneHolds.get(channel);
  if (history === undefined) {
    history = createLaneHoldHistory();
    state.laneHolds.set(channel, history);
  }
  return history;
}

/**
 * Whether `channel`'s key was down at `atMs`, read off the recorded presses and releases, so it does not matter when
 * the question is asked or in what order the driver applied the inputs around `atMs`; an input at `atMs` itself comes
 * first.
 */
function wasLaneDownAtMs(state: JudgeCoreState, channel: string, atMs: number): boolean {
  const history = state.laneHolds.get(channel);
  // A key-state hold that came without a press is only known to be down now.
  if (history === undefined || history.spans.length === 0) return state.heldChannels.has(channel);
  return wasLaneDownAt(history, atMs);
}

/**
 * The explosion sample event of a mine, or `undefined` when its slot (`#WAV00` unless `sampleKey` names another, as
 * a stitched NONSTOP stage's does) has no file.
 */
export function resolveLandmineExplosionEvent(
  landmineEvent: BeMusicEvent,
  resources: Readonly<Record<string, string>>,
  sampleKey: string = LANDMINE_EXPLOSION_SAMPLE_KEY,
): BeMusicEvent | undefined {
  const sourcePath = resources[sampleKey];
  if (typeof sourcePath !== 'string' || sourcePath.length === 0) {
    return undefined;
  }
  return {
    ...landmineEvent,
    value: sampleKey,
  };
}

/**
 * The explosion slot of a mine at `seconds` under `cues` (`JudgeCoreConfig.landmineSampleKeys`): the last cue at or
 * before it, `undefined` (silent) when that cue names none, and `#WAV00` without cues or before the first.
 */
export function resolveLandmineSampleKey(
  cues: ReadonlyArray<{ seconds: number; sampleKey?: string }> | undefined,
  seconds: number,
): string | undefined {
  let key: string | undefined = LANDMINE_EXPLOSION_SAMPLE_KEY;
  for (const cue of cues ?? []) {
    if (cue.seconds > seconds) break;
    key = cue.sampleKey;
  }
  return key;
}

function detonateLandmine(
  state: JudgeCoreState,
  landmine: TimedLandmineNote,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  if (!markLandmineJudged(state, landmine)) {
    return;
  }
  const { config } = state;
  if (isJudgingClosed(state) || landmine.dummy === true) {
    return;
  }
  if (landmine.potion === true) {
    // A KaleidBeat potion only refills the gauge: no sound, no judgment, no count. The raw path drops the gain on a
    // gauge that never recovers.
    const recovery = landmine.recovery ?? 0;
    applyGaugeDelta(state, nowSec, recovery, 'potion', emit);
    if (!state.config.omitTraceEffects) {
      emit({
        kind: 'trace',
        name: 'potion',
        seconds: nowSec,
        fields: [
          ['channel', landmine.channel],
          ['recovery', recovery],
        ],
      });
    }
    return;
  }
  const landmineGaugeEffect = resolveLandmineGaugeEffect(
    landmine.event,
    config.idBase,
    config.sourceFormat,
    config.mineDamageBase,
  );
  const explosionKey = landmine.silent
    ? undefined
    : resolveLandmineSampleKey(config.landmineSampleKeys, landmine.seconds);
  const landmineExplosionEvent =
    explosionKey === undefined
      ? undefined
      : resolveLandmineExplosionEvent(landmine.event, config.wavResources, explosionKey);
  if (landmineExplosionEvent) {
    emit({
      kind: 'sound',
      source: 'mine-hit',
      event: landmineExplosionEvent,
      seconds: nowSec,
      channel: landmine.channel,
    });
  }
  // LR2beta3 counts one POOR without applying an ordinary POOR judgment: no combo break or judge gauge damage.
  // That-Which-Must-Not-Be-Named imports that policy (#1169); beatoraja stays gauge-only. Raw damage bypasses guts and TOTAL modifiers.
  if (config.ruleset.mineTrigger === 'press-ahead-or-hold') {
    state.summary.poor += 1;
    state.summary.minePoor = (state.summary.minePoor ?? 0) + 1;
  }
  applyGaugeDelta(state, nowSec, landmineGaugeEffect.gaugeDelta, 'mine-hit', emit);
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'mine-hit',
      seconds: nowSec,
      fields: [
        ['channel', landmine.channel],
        ['value', landmineGaugeEffect.objectValue],
        ['damage', landmineGaugeEffect.damage],
      ],
    });
  }
}

/** Upper bound (µs) on the scanned mine reach, so a mine scan can stop at mines too far ahead to matter. */
const LANDMINE_SCAN_AHEAD_US = 1_000_000;

// Keep a STRICTMINE item available after crossing through the late GREAT window at its chart position.
function itemDeadlineUs(config: JudgeCoreState['config'], seconds: number): number {
  return toJudgeUs(seconds) - (config.ruleset.strictMine ? windowTablesAt(config, seconds).note.judges[1][0] : 0);
}

/** Check held inputs once at crossing, even if a later press can still trigger the item. */
export function processLandminePassage(
  state: JudgeCoreState,
  nowSec: number,
  nowMs: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  const landmineNotes = config.landmineNotes;
  const reversalSeconds = config.reversalSeconds;
  const nowUs = toJudgeUs(nowSec);
  // Allocated only once a check falls due: most frames have none.
  let due: Array<{ atUs: number; landmine: TimedLandmineNote; phase: 2 | 3 }> | undefined;
  for (let index = state.landmineExpireCursor; index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    if (reversalSeconds !== undefined && landmine.seconds >= reversalSeconds) {
      // Mines at or behind the LR2 reversal are frozen with the pump (#134) — they neither detonate nor retire.
      break;
    }
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs - LANDMINE_SCAN_AHEAD_US >= nowUs) {
      break;
    }
    if (landmine.judged) {
      continue;
    }
    // Crossing (2) precedes retirement (3) when they coincide.
    if (mineUs < nowUs) {
      if ((state.landminePhases.get(landmine) ?? 0) < 2) {
        (due ??= []).push({ atUs: mineUs, landmine, phase: 2 });
      }
      const deadline = itemDeadlineUs(config, landmine.seconds);
      if (deadline < nowUs) (due ??= []).push({ atUs: deadline, landmine, phase: 3 });
    }
  }
  if (due !== undefined) {
    due.sort(
      (left, right) =>
        left.atUs - right.atUs ||
        compareJudgeChannels(left.landmine.channel, right.landmine.channel) ||
        left.phase - right.phase,
    );
    for (const check of due) {
      if (check.landmine.judged) {
        continue;
      }
      state.landminePhases.set(check.landmine, check.phase);
      if (check.phase === 3) {
        markLandmineJudged(state, check.landmine);
        continue;
      }
      const atMs = nowMs - (nowSec - check.atUs / 1e6) * config.judgeMsPerChartSecond;
      if (wasLaneDownAtMs(state, check.landmine.channel, atMs)) {
        detonateLandmine(state, check.landmine, nowSec, emit);
      }
    }
  }
  while (state.landmineExpireCursor < landmineNotes.length && landmineNotes[state.landmineExpireCursor]!.judged) {
    state.landmineExpireCursor += 1;
  }
}

/**
 * Puts the mines and potions that left the line at or after chart second `sinceSeconds` without going off back to be
 * checked, for a press at that second which had no lane until now (ANY KEY).
 */
export function reopenRetiredLandmines(state: JudgeCoreState, sinceSeconds: number): void {
  const { config, landminePhases } = state;
  const sinceUs = toJudgeUs(sinceSeconds);
  for (const landmine of config.landmineNotes) {
    if (landminePhases.get(landmine) !== 3 || landmine.conditionalHidden === true) continue;
    if (itemDeadlineUs(config, landmine.seconds) < sinceUs) continue;
    landminePhases.delete(landmine);
    landmine.judged = false;
    state.remainingLandmineNotes += 1;
  }
  state.landmineExpireCursor = 0;
}

/**
 * Where a scan of `notes` from `cursor` starts to see the notes the `#CONDITIONAL` blocks ahead decide too: the cursor
 * skips the ones that wait for their branch.
 */
function undecidedScanStart(
  state: JudgeCoreState,
  notes: readonly (TimedLandmineNote | TimedPlayableNote)[],
  cursor: number,
): number {
  const next = nextConditionalBlock(state.config.conditional, state.conditionalCursor);
  return next === undefined ? cursor : Math.min(cursor, lowerBoundBySeconds(notes, next.seconds));
}

/** What the mines and potions did with a press ({@link detonateLandminesOnPress}). */
export interface LandminePress {
  /** The lanes whose press a mine or potion took: the press judges no note on them. */
  readonly absorbed?: ReadonlySet<string>;
  /**
   * A mine or potion the press would set off is one a `#CONDITIONAL` block ahead decides: ask again once it has. Under
   * STRICTMINE nothing went off yet; otherwise the mines in play did.
   */
  readonly undecided?: true;
}

const NO_LANDMINE_PRESS: LandminePress = {};
const UNDECIDED_LANDMINE_PRESS: LandminePress = { undecided: true };

/**
 * LR2beta3 key-down detonates only ahead of the line, strictly inside GREAT; That-Which-Must-Not-Be-Named imports the rule on its own
 * GREAT window. Detonation never consumes the press: note judgment still runs.
 *
 * A chart that declares KaleidBeat's `#OPTION STRICTMINE` runs {@link absorbPressOnStrictItems} instead, under every
 * ruleset.
 */
export function detonateLandminesOnPress(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): LandminePress {
  const { config } = state;
  const strictMine = config.ruleset.strictMine === true;
  if (config.ruleset.mineTrigger === 'hold' && !strictMine) {
    return NO_LANDMINE_PRESS;
  }
  const reversalSeconds = config.reversalSeconds;
  if (reversalSeconds !== undefined && toJudgeUs(nowSec) > toJudgeUs(reversalSeconds)) {
    // The press leg is dead past the reversal (#134); a press at the reversal itself still counts.
    return NO_LANDMINE_PRESS;
  }
  if (strictMine) {
    return absorbPressOnStrictItems(state, channels, nowSec, emit);
  }
  const landmineNotes = config.landmineNotes;
  const nowUs = toJudgeUs(nowSec);
  let undecided = false;
  const start = undecidedScanStart(state, landmineNotes, state.landmineExpireCursor);
  for (let index = start; index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    if (reversalSeconds !== undefined && landmine.seconds >= reversalSeconds) {
      // The early reach must not detonate mines positioned behind the reversal (#134).
      break;
    }
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs - LANDMINE_SCAN_AHEAD_US > nowUs) {
      break;
    }
    // A potion is taken only by holding through it unless the chart declares STRICTMINE, and a dummy by nothing.
    if (landmine.potion === true || landmine.dummy === true || !channels.has(landmine.channel)) {
      continue;
    }
    const awaited = awaitsConditionalBlock(config.conditional, state.conditionalCursor, landmine);
    if (landmine.judged && !awaited) {
      continue;
    }
    // Read the window in force at the press (`#EXRANK` can change it).
    if (mineUs >= nowUs && mineUs - nowUs < windowTablesAt(config, nowSec).note.judges[1][1]) {
      if (awaited) undecided = true;
      else detonateLandmine(state, landmine, nowSec, emit);
    }
  }
  return undecided ? UNDECIDED_LANDMINE_PRESS : NO_LANDMINE_PRESS;
}

/** How far ahead of a press KaleidBeat looks for the mine or potion that takes it. */
const STRICT_ITEM_REACH_US = 1_000_000;

/**
 * KaleidBeat's `STRICTMINE` press: on each pressed lane the first mine or potion in reach, up to one second ahead, takes
 * the press unless a note of the lane is waiting at or before it. It goes off when it is strictly inside the
 * GREAT window and is left alone otherwise; either way the press judges no note of that lane and charges no empty
 * POOR. A lane whose long note is being held keeps its press.
 */
function absorbPressOnStrictItems(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): LandminePress {
  const { config } = state;
  const landmineNotes = config.landmineNotes;
  const reversalSeconds = config.reversalSeconds;
  const nowUs = toJudgeUs(nowSec);
  let fronts: Map<string, TimedLandmineNote> | undefined;
  const start = undecidedScanStart(state, landmineNotes, state.landmineExpireCursor);
  for (let index = start; index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    if (reversalSeconds !== undefined && landmine.seconds >= reversalSeconds) break;
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs - STRICT_ITEM_REACH_US > nowUs) break;
    if (
      (landmine.judged && !awaitsConditionalBlock(config.conditional, state.conditionalCursor, landmine)) ||
      landmine.dummy === true ||
      (mineUs < nowUs && itemDeadlineUs(config, landmine.seconds) <= nowUs) ||
      !channels.has(landmine.channel) ||
      state.activeLongNotes.has(landmine.channel) ||
      fronts?.has(landmine.channel) === true
    ) {
      continue;
    }
    (fronts ??= new Map()).set(landmine.channel, landmine);
  }
  if (fronts === undefined) return NO_LANDMINE_PRESS;
  const taking: TimedLandmineNote[] = [];
  for (const [channel, front] of fronts) {
    const waiting = findWaitingNoteAtOrBefore(state, channel, front.seconds);
    if (waiting === 'in-play') continue;
    if (waiting === 'undecided' || awaitsConditionalBlock(config.conditional, state.conditionalCursor, front))
      return UNDECIDED_LANDMINE_PRESS;
    taking.push(front);
  }
  if (taking.length === 0) return NO_LANDMINE_PRESS;
  const greatUs = windowTablesAt(config, nowSec).note.judges[1][1];
  for (const front of taking) {
    if (toJudgeUs(front.seconds) - nowUs < greatUs) {
      detonateLandmine(state, front, nowSec, emit);
    }
  }
  return { absorbed: new Set(taking.map((front) => front.channel)) };
}

/**
 * Whether `channel` has an unjudged note at or before `seconds`: one in play whatever comes, or only one that a
 * `#CONDITIONAL` block ahead decides.
 */
function findWaitingNoteAtOrBefore(
  state: JudgeCoreState,
  channel: string,
  seconds: number,
): 'in-play' | 'undecided' | undefined {
  const { conditional, scorableNotes } = state.config;
  let found: 'undecided' | undefined;
  const start = undecidedScanStart(state, scorableNotes, state.scorableMissCursor);
  for (let index = start; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (note.seconds > seconds) break;
    if (note.zone !== undefined || note.channel !== channel) continue;
    if (awaitsConditionalBlock(conditional, state.conditionalCursor, note)) found = 'undecided';
    else if (!note.judged) return 'in-play';
  }
  return found;
}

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
  const nowUs = toJudgeUs(referenceSeconds);
  for (;;) {
    // Plain records rather than closures, so a frame with nothing due allocates nothing (closures over this frame's
    // arguments would make V8 allocate their context on every call).
    let due: AutoScratchDue[] | undefined;
    for (const pending of state.pendingAutoScratchLongNotes) {
      const atUs = toJudgeUs(pending.endSeconds);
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
        const atUs = toJudgeUs(note.seconds);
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
      applyAutoPerfect(state, note.channel, referenceSeconds, emit);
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
  applyAutoPerfect(state, note.channel, referenceSeconds, emit);
  emit({ kind: 'poor-trace', action: 'clear', seconds: referenceSeconds });
}

function applyAutoPerfect(state: JudgeCoreState, channel: string, seconds: number, emit: JudgeCoreEffectSink): void {
  if (isJudgingClosed(state)) {
    return;
  }
  applyJudgeToSummary(state.summary, 'PERFECT', state.scoreTracker);
  applyGaugeJudge(state, seconds, 'PERFECT', emit);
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
  applyAutoPerfect(state, pending.note.channel, referenceSeconds, emit);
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
  const nowUs = toJudgeUs(referenceSeconds);
  // Every note past its own deadline, whatever lane it is on (the deadlines differ by lane and by `#EXRANK`), missed in
  // time order and, at one instant, in channel order.
  // Allocated only once a note falls due: most frames miss nothing.
  let due: Array<{ atUs: number; note: TimedPlayableNote }> | undefined;
  for (let index = state.scorableMissCursor; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (toJudgeUs(note.seconds) >= nowUs) {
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
    if (isJudgingClosed(state)) {
      continue;
    }
    applyJudgeToSummary(state.summary, 'POOR', state.scoreTracker);
    applyGaugeJudge(state, referenceSeconds, 'POOR', emit, 'miss');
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
    if (noteOwesTailMiss(config.ruleset, note)) {
      applyTailMissPoor(state, referenceSeconds, emit);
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
    (config.reversalSeconds === undefined || hold.endSeconds < config.reversalSeconds)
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
    (releaseSeconds - hold.endSeconds) * 1000,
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
  if (hold !== undefined && atSeconds < hold.endSeconds) keepJudgedTail(state.config.conditional, hold.note);
  state.activeLongNotes.delete(channel);
  state.longNoteSettleMs.delete(channel);
  state.longHoldReleaseSeconds.delete(channel);
  if (passing !== undefined) {
    setHCNGaining(state, channel, toJudgeUs(atSeconds), emit);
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
  applyResolvedManualJudge(state, channel, judge, atSeconds, emit, true);
}

// ---- Hell Charge gauge ticks -----------------------------------------------------------------------------------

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
  const startUs = Math.max(toJudgeUs(note.seconds), judgedUs);
  const counter = new HCNTickCounter(startUs);
  const gaining = isLaneDown(state, note.channel);
  counter.setGaining(gaining, startUs, () => undefined);
  const passing: HCNPassingState = { note, endUs: toJudgeUs(endSeconds), counter, tailGood: false };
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
export function setHCNGaining(state: JudgeCoreState, channel: string, atUs: number, emit: JudgeCoreEffectSink): void {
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

/** Runs every passing Hell Charge note's ticks up to `nowUs` (channel order), and ends those whose tail has passed. */
function advanceHCNPassing(state: JudgeCoreState, nowUs: number, emit: JudgeCoreEffectSink): void {
  if (state.hcnPassing.size === 0) {
    return;
  }
  const passings = [...state.hcnPassing.entries()].sort(([left], [right]) => compareJudgeChannels(left, right));
  for (const [channel, first] of passings) {
    for (let passing: HCNPassingState | undefined = first; passing !== undefined; passing = passing.next) {
      passing.counter.advance(Math.min(nowUs, passing.endUs), (gain, tickUs) =>
        applyHCNGaugeTick(state, tickUs / 1e6, gain, emit),
      );
      if (nowUs <= passing.endUs) {
        state.hcnPassing.set(channel, passing);
        break;
      }
      emit({ kind: 'ui', command: { kind: 'hell-charge', channel, beat: passing.note.beat, state: 'passed' } });
      if (passing.next === undefined) {
        state.hcnPassing.delete(channel);
      }
    }
  }
}

/** The microsecond past which a charge tail still held is a missed POOR: the tail's late window closes there. */
function resolveChargeTailDeadlineUs(state: JudgeCoreState, channel: string, hold: ActiveLongNoteState): number {
  return (
    toJudgeUs(hold.endSeconds) + judgeWindowLateReachUs(judgeWindowsFor(state.config, channel, hold.endSeconds, true))
  );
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

const NO_ACTIVE_LONG_NOTES: readonly (readonly [string, ActiveLongNoteState])[] = [];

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

  // Holds are judged on the judge clock: past an LR2 reversal it is the mirrored `t' = 2R - now`, which never reaches
  // a tail beyond R — a hold spanning the reversal stays open while held and BADs on release, as in LR2
  // (`LR2f.cpp:7613-7616`). Judgments, logs and UI cues keep the true clock.
  const judgeSec = toJudgeClock(config, nowSec);
  const judgeUs = toJudgeUs(judgeSec);
  // Tails reached at one instant settle in channel order, the tie-break the replay simulator uses.
  // Snapshot only while a long note is held: most frames hold none.
  const holds =
    state.activeLongNotes.size === 0
      ? NO_ACTIVE_LONG_NOTES
      : [...state.activeLongNotes.entries()].sort(([left], [right]) => compareJudgeChannels(left, right));
  for (const [channel, hold] of holds) {
    // A long note is held while its lane is down, and while a let-go one waits out the ruleset's release margin.
    const settleMs = state.heldChannels.has(channel) ? undefined : state.longNoteSettleMs.get(channel);
    const isHolding = state.heldChannels.has(channel) || (settleMs !== undefined && nowMs <= settleMs);
    // The tail is judged against the release instant when there was one — a frame can be hundreds of chart
    // milliseconds wide at high `speed`, and quantizing to it would turn a clean release into a GOOD.
    const releaseSeconds = state.longHoldReleaseSeconds.get(channel);
    const tailJudgeSeconds = releaseSeconds === undefined ? judgeSec : toJudgeClock(config, releaseSeconds);
    // When the tail resolves on the true clock (the release instant, or this step).
    const tailAtSeconds = releaseSeconds ?? nowSec;
    if (hold.mode === 1 && !isHolding && tailJudgeSeconds < hold.endSeconds) {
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
    if (isHolding && config.reversalSeconds !== undefined && hold.endSeconds >= config.reversalSeconds) continue;
    // A tail settles once time has moved past it (whole microseconds, like every timed judgment).
    if (judgeUs > toJudgeUs(hold.endSeconds)) {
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
        const signedDeltaMs = (judgeSec - hold.endSeconds) * 1000;
        finalizeActiveLongNote(
          state,
          channel,
          resolveLongNoteTailJudge(hold, { kind: 'PERFECT', signedDeltaMs }),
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
        // has until the tail's late window closes to let go, exactly as the replay simulator models it.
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
          releaseSeconds !== undefined && tailJudgeSeconds < hold.endSeconds && lnReleaseWaitsForTail(config, hold)
            ? {
                kind: earlyReleaseJudge(config, channel, hold, tailJudgeSeconds).kind,
                signedDeltaMs: (tailJudgeSeconds - hold.endSeconds) * 1000,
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
      const finalJudge =
        isChargeLongNoteMode(hold.mode) && releaseSeconds === undefined
          ? resolveLongNoteTailJudge(hold, {
              kind: heldTail !== undefined ? heldTail.note : 'POOR',
              signedDeltaMs: (judgeSec - hold.endSeconds) * 1000,
            })
          : resolveLongNoteTailJudge(
              hold,
              resolveManualTimedJudge(
                (tailJudgeSeconds - hold.endSeconds) * 1000,
                judgeWindowsFor(config, channel, tailJudgeSeconds, true),
              ),
            );
      finalizeActiveLongNote(state, channel, finalJudge, tailAtSeconds, emit);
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
      const released = resolveManualTimedJudge(
        (tailJudgeSeconds - hold.endSeconds) * 1000,
        judgeWindowsFor(config, channel, tailJudgeSeconds, true),
      );
      // plugout: a release before the tail's windows is a BAD ("RELASE TOO FAST"), not a missed POOR.
      const earlyRelease = config.ruleset.heldChargeTail?.earlyRelease;
      finalizeActiveLongNote(
        state,
        channel,
        resolveLongNoteTailJudge(
          hold,
          earlyRelease !== undefined && released.kind === 'POOR' && released.signedDeltaMs < 0
            ? { ...released, kind: earlyRelease }
            : released,
        ),
        tailAtSeconds,
        emit,
      );
    }
  }

  advanceHCNPassing(state, toJudgeUs(nowSec), emit);

  // Clamped to the reversal: notes whose miss deadline falls before it are still missed on time, while everything past
  // it stays unjudged forever — matching LR2's frozen judge pump.
  applyAutoScratchJudgements(state, clampToReversal(config, nowSec), emit);
  applyExpiredScorableJudgements(state, clampToReversal(config, nowSec), emit);
  retireZoneInnerNotes(state, clampToReversal(config, nowSec), emit);

  processLandminePassage(state, nowSec, nowMs, emit);
  markExpiredInvisibleNotes(state, nowSec);
  retireDummyNotes(config.dummyNotes, nowSec);
}

/**
 * The earliest microsecond, at or after `afterUs`, at which a timed judgment falls due: a long-note tail, a charge
 * tail's late window or a release waiting to settle, an AUTO SCRATCH note or tail, a miss deadline, a mine check. A
 * judgment falls due once time has moved past its microsecond, so a replay that steps to the microsecond after each
 * settles one instant per step, in the same order as the replay simulator. `Infinity` when nothing is pending.
 */
export function nextTimedJudgmentUs(state: JudgeCoreState, afterUs: number): number {
  const { config } = state;
  const reversalUs =
    config.reversalSeconds === undefined ? Number.POSITIVE_INFINITY : toJudgeUs(config.reversalSeconds);
  let next = Number.POSITIVE_INFINITY;
  const consider = (atUs: number): void => {
    if (atUs >= afterUs && atUs < next) {
      next = atUs;
    }
  };
  for (const [channel, hold] of state.activeLongNotes) {
    const settleMs = state.longNoteSettleMs.get(channel);
    if (!state.heldChannels.has(channel) && settleMs !== undefined && Number.isFinite(settleMs)) {
      consider(toJudgeUs(settleMs / config.judgeMsPerChartSecond));
    }
    if (toJudgeUs(hold.endSeconds) >= reversalUs) {
      // The mirrored judge clock never reaches a tail past the LR2 reversal.
      continue;
    }
    if (isChargeLongNoteMode(hold.mode)) {
      // Passing a charge tail settles nothing but plugout's held scratch: the release judges it, until its late window
      // closes.
      if (config.ruleset.heldChargeTail !== undefined && config.scratchChannels.has(channel)) {
        consider(toJudgeUs(hold.endSeconds));
      }
      consider(resolveChargeTailDeadlineUs(state, channel, hold));
    } else {
      consider(toJudgeUs(hold.endSeconds));
    }
  }
  for (const passing of state.hcnPassing.values()) {
    consider(Math.min(passing.counter.nextTickUs(), passing.endUs));
  }
  // The next `#CONDITIONAL` block is evaluated there, before the notes it switches come into reach.
  const nextBlockSeconds = nextConditionalSeconds(config.conditional, state.conditionalCursor);
  if (nextBlockSeconds !== undefined) consider(toJudgeUs(nextBlockSeconds) - 1);
  for (const pending of state.pendingAutoScratchLongNotes) {
    if (toJudgeUs(pending.endSeconds) < reversalUs) consider(toJudgeUs(pending.endSeconds));
  }
  if (config.autoScratch) {
    for (let index = state.autoScratchCursor; index < state.autoScratchNotes.length; index += 1) {
      const note = state.autoScratchNotes[index]!;
      if (!note.judged && toJudgeUs(note.seconds) >= afterUs) {
        if (toJudgeUs(note.seconds) < reversalUs) consider(toJudgeUs(note.seconds));
        break;
      }
    }
  }
  const scorableNotes = config.scorableNotes;
  for (let index = state.scorableMissCursor; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (toJudgeUs(note.seconds) > next) {
      break;
    }
    if (note.judged) {
      continue;
    }
    const deadlineUs = resolveScorableDeadlineUs(state, note);
    if (deadlineUs < reversalUs) consider(deadlineUs);
  }
  const landmineNotes = config.landmineNotes;
  for (let index = state.landmineExpireCursor; index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs >= reversalUs || mineUs - LANDMINE_SCAN_AHEAD_US > next) {
      break;
    }
    if (landmine.judged) {
      continue;
    }
    consider(mineUs);
    if (config.ruleset.strictMine) consider(itemDeadlineUs(config, landmine.seconds));
  }
  return next;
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
  settleTimedJudgments(state, toJudgeUs(state.advancedThroughSeconds), toJudgeUs(nowSec), emit);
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
  // own instant, as the replay simulator does when its clock runs out.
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
    if (reversalSeconds !== undefined && note.seconds + resolveMissDeadlineSeconds(config, note) >= reversalSeconds) {
      outstandingPastReversal = true;
      continue;
    }
    missingCount += 1;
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
