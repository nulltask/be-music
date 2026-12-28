import type { BeMusicEvent } from '@be-music/chart-source';
import { lowerBoundBySeconds } from '../judging.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { awaitsConditionalBlock, nextConditionalBlock } from './conditional-play.ts';
import {
  applyGaugeDelta,
  compareJudgeChannels,
  isJudgingClosed,
  markLandmineJudged,
  toJudgeUs,
  windowTablesAt,
} from './judge-core-score.ts';
import { type JudgeCoreEffectSink, type JudgeCoreState, LANDMINE_EXPLOSION_SAMPLE_KEY } from './judge-core-types.ts';
import { resolveLandmineGaugeEffect } from './landmine.ts';
import { createLaneHoldHistory, type LaneHoldHistory, wasLaneDownAt } from './lane-hold.ts';

/** Judgment-core mines and KaleidBeat potions: which go off, on a press or as they cross the line on a held lane. */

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

/** The earliest microsecond from `afterUs` to `untilUs` at which a mine or potion is checked, `untilUs` when none is. */
export function nextLandmineCheckUs(
  state: JudgeCoreState,
  afterUs: number,
  untilUs: number,
  reversalUs: number,
): number {
  const { config, landmineExpireCursor } = state;
  let next = untilUs;
  const consider = (atUs: number): void => {
    if (atUs >= afterUs && atUs < next) next = atUs;
  };
  for (let index = landmineExpireCursor; index < config.landmineNotes.length; index += 1) {
    const landmine = config.landmineNotes[index]!;
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs >= reversalUs || mineUs - LANDMINE_SCAN_AHEAD_US > next) break;
    if (landmine.judged) continue;
    consider(mineUs);
    if (config.ruleset.strictMine) consider(itemDeadlineUs(config, landmine.seconds));
  }
  return next;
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
