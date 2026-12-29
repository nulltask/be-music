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
 * Whether `channel`'s key was down at chart µs `atUs`, read off the recorded presses and releases, so it does not matter when
 * the question is asked or in what order the driver applied the inputs around `atUs`; an input at `atUs` itself comes
 * first.
 */
function wasLaneDownAtUs(state: JudgeCoreState, channel: string, atUs: number): boolean {
  const history = state.laneHolds.get(channel);
  // A key-state hold that came without a press is only known to be down now.
  if (history === undefined || history.spans.length === 0) return state.heldChannels.has(channel);
  return wasLaneDownAt(history, atUs);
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

/**
 * Checks held inputs once as an item crosses the line, even if a later press can still trigger it. Under LR2's rule a mine
 * behind a note still to be judged is checked when that note has left the lane instead.
 */
export function processLandminePassage(state: JudgeCoreState, nowSec: number, emit: JudgeCoreEffectSink): void {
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
      const phase = state.landminePhases.get(landmine) ?? 0;
      // One still behind a note at the reversal stays there, whatever then becomes of the note.
      if (phase === 1 && nowSec > (reversalSeconds ?? Number.POSITIVE_INFINITY)) continue;
      // Each instant has a step of its own, so the note a mine waited behind was missed in this one.
      const crossingUs = phase === 1 ? nowUs - 1 : mineUs;
      if (phase < 2) {
        if (waitsBehindNote(state, landmine)) {
          state.landminePhases.set(landmine, 1);
          continue;
        }
        (due ??= []).push({ atUs: crossingUs, landmine, phase: 2 });
      }
      const deadline = Math.max(crossingUs, itemDeadlineUs(config, landmine.seconds));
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
      if (wasLaneDownAtUs(state, check.landmine.channel, check.atUs)) {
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

/** What the mines and potions did with a press ({@link pressLandmines}). */
export interface LandminePress {
  /** The lanes whose press a mine or potion took: the press judges no note on them. */
  readonly absorbed?: ReadonlySet<string>;
  /** A `#CONDITIONAL` block ahead decides what the press meets: ask again once it has. Nothing went off yet. */
  readonly undecided?: true;
}

const NO_LANDMINE_PRESS: LandminePress = {};
const UNDECIDED_LANDMINE_PRESS: LandminePress = { undecided: true };

/** How far ahead of a press to look for the mine or potion that takes it: no note further ahead draws an empty POOR. */
const ITEM_REACH_US = 1_000_000;

/** Whether a press can meet mines at all: under LR2's rule, or by the chart's `#OPTION STRICTMINE`. */
export function mayPressLandmines({ mineTrigger, strictMine }: JudgeCoreState['config']['ruleset']): boolean {
  return mineTrigger === 'press-ahead-or-hold' || strictMine === true;
}

/** Whether a press can take `landmine`: a dummy is taken by nothing, a potion only under `STRICTMINE`. */
function isPressable({ ruleset }: JudgeCoreState['config'], landmine: TimedLandmineNote): boolean {
  return landmine.dummy !== true && (landmine.potion !== true || ruleset.strictMine === true);
}

/**
 * Gives a press to the mines of its lanes. On each lane the first mine ahead takes it, unless a note of the lane is
 * waiting at or before that mine: the mine goes off when it is strictly inside the GREAT window and is left alone
 * otherwise, and either way the press judges no note of the lane and charges no empty POOR. LR2 (OpenLR2
 * `ProcSinglenote`, `LR2f.cpp:7437-7463`) judges each lane by its next object alone; That-Which-Must-Not-Be-Named
 * imports the rule on its own GREAT window.
 *
 * KaleidBeat's `#OPTION STRICTMINE` declares the same rule under every ruleset, for potions too, and up to the late edge
 * of the GREAT window.
 *
 * A lane whose long note is held keeps its press. LR2 has no mine inside a long note; in a replay that recorded one, it
 * goes off all the same, but for `STRICTMINE`.
 */
export function pressLandmines(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): LandminePress {
  const pressed = findPressedLandmines(state, channels, nowSec);
  if (pressed === 'undecided') return UNDECIDED_LANDMINE_PRESS;
  if (pressed === undefined) return NO_LANDMINE_PRESS;
  const { taking, absorbed } = pressed;
  const nowUs = toJudgeUs(nowSec);
  // Read the window in force at the press (`#EXRANK` can change it).
  const greatUs = windowTablesAt(state.config, nowSec).note.judges[1][1];
  for (const landmine of taking) {
    if (toJudgeUs(landmine.seconds) - nowUs < greatUs) detonateLandmine(state, landmine, nowSec, emit);
  }
  return absorbed.size === 0 ? NO_LANDMINE_PRESS : { absorbed };
}

/**
 * The mines a press at `nowSec` is given to ({@link pressLandmines}) and the lanes it judges no note of, `undefined`
 * without one, or whether a `#CONDITIONAL` block ahead decides it. Reads the state only.
 */
export function findPressedLandmines(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): { readonly taking: readonly TimedLandmineNote[]; readonly absorbed: ReadonlySet<string> } | 'undecided' | undefined {
  const { config } = state;
  const { landmineNotes, reversalSeconds } = config;
  const nowUs = toJudgeUs(nowSec);
  if (!mayPressLandmines(config.ruleset)) return undefined;
  // The press leg is dead past the reversal (#134); a press at the reversal itself still counts.
  if (reversalSeconds !== undefined && nowUs > toJudgeUs(reversalSeconds)) return undefined;
  let fronts: Map<string, TimedLandmineNote> | undefined;
  const taking: TimedLandmineNote[] = [];
  const start = undecidedScanStart(state, landmineNotes, state.landmineExpireCursor);
  for (let index = start; index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    // The early reach must not detonate mines positioned behind the reversal (#134).
    if (reversalSeconds !== undefined && landmine.seconds >= reversalSeconds) break;
    const mineUs = toJudgeUs(landmine.seconds);
    if (mineUs - ITEM_REACH_US > nowUs) break;
    const { channel } = landmine;
    if (!channels.has(channel) || !isPressable(config, landmine)) continue;
    const awaited = awaitsConditionalBlock(config.conditional, state.conditionalCursor, landmine);
    if (landmine.judged && !awaited) continue;
    if (mineUs < nowUs && itemDeadlineUs(config, landmine.seconds) <= nowUs) continue;
    const hold = state.activeLongNotes.get(channel);
    if (hold !== undefined) {
      const covered = config.ruleset.strictMine !== true && mineUs <= toJudgeUs(hold.endSeconds);
      if (covered && !awaited) taking.push(landmine);
    } else if (fronts?.has(channel) !== true) {
      (fronts ??= new Map()).set(channel, landmine);
    }
  }
  const absorbed = new Set<string>();
  for (const [channel, front] of fronts ?? []) {
    const waiting = findWaitingNoteAtOrBefore(state, channel, front.seconds);
    if (waiting === 'in-play') continue;
    if (waiting === 'undecided' || awaitsConditionalBlock(config.conditional, state.conditionalCursor, front))
      return 'undecided';
    taking.push(front);
    absorbed.add(channel);
  }
  return taking.length === 0 ? undefined : { taking, absorbed };
}

/** The first mine left on `channel` from chart second `fromSeconds` on that LR2's rule gives a press to. */
function findNextLandmine(state: JudgeCoreState, channel: string, fromSeconds: number): TimedLandmineNote | undefined {
  const { config } = state;
  const { landmineNotes, reversalSeconds = Number.POSITIVE_INFINITY } = config;
  const fromUs = toJudgeUs(fromSeconds);
  // One microsecond wider than the search: the mine and the note it comes after are compared in whole microseconds.
  const cursor = Math.max(state.landmineExpireCursor, lowerBoundBySeconds(landmineNotes, fromSeconds - 1e-6));
  for (let index = undecidedScanStart(state, landmineNotes, cursor); index < landmineNotes.length; index += 1) {
    const landmine = landmineNotes[index]!;
    if (landmine.seconds >= reversalSeconds) return undefined;
    if (landmine.channel !== channel || toJudgeUs(landmine.seconds) < fromUs || !isPressable(config, landmine))
      continue;
    if (!landmine.judged || awaitsConditionalBlock(config.conditional, state.conditionalCursor, landmine))
      return landmine;
  }
  return undefined;
}

/**
 * LR2: whether a press on `channel` at `nowSec` sounds nothing, since the lane's next object is a mine, however far
 * ahead (`ProcSinglenote` returns before it plays the lane's sound).
 */
export function isSilencedByLandmine(state: JudgeCoreState, channel: string, nowSec: number): boolean {
  const { ruleset, reversalSeconds = Number.POSITIVE_INFINITY } = state.config;
  if (ruleset.mineTrigger !== 'press-ahead-or-hold' || nowSec > reversalSeconds) return false;
  const next = findNextLandmine(state, channel, Number.NEGATIVE_INFINITY);
  return next?.judged === false && findWaitingNoteAtOrBefore(state, channel, next.seconds) === undefined;
}

/**
 * The mine a BAD at `nowSec` on `consumed` goes on to when no note of the lane comes before it (`RulesetConfig.multiBad`),
 * and whether a `#CONDITIONAL` block has yet to decide it. The mines are out of a press's reach past the reversal.
 */
export function findChainedLandmine(
  state: JudgeCoreState,
  consumed: TimedPlayableNote,
  nowSec: number,
): { readonly landmine: TimedLandmineNote; readonly awaited: boolean } | undefined {
  const { config } = state;
  if (!mayPressLandmines(config.ruleset) || nowSec > (config.reversalSeconds ?? Number.POSITIVE_INFINITY))
    return undefined;
  const landmine = findNextLandmine(state, consumed.channel, consumed.seconds);
  return (
    landmine && {
      landmine,
      awaited: awaitsConditionalBlock(config.conditional, state.conditionalCursor, landmine),
    }
  );
}

/** Gives a press that went on from a BAD to `landmine`: it goes off unless it is GREAT or more ahead. */
export function pressChainedLandmine(
  state: JudgeCoreState,
  landmine: TimedLandmineNote,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const greatUs = windowTablesAt(state.config, nowSec).note.judges[1][1];
  if (toJudgeUs(landmine.seconds) - toJudgeUs(nowSec) < greatUs) detonateLandmine(state, landmine, nowSec, emit);
}

/**
 * Whether `landmine`, which is crossing the line, waits for a note of its lane at or before it that is still to be
 * judged. LR2 gets to the mine once that note has left the lane.
 */
function waitsBehindNote(state: JudgeCoreState, landmine: TimedLandmineNote): boolean {
  const { mineTrigger, strictMine } = state.config.ruleset;
  if (mineTrigger !== 'press-ahead-or-hold' || strictMine === true || !isPressable(state.config, landmine))
    return false;
  return findWaitingNoteAtOrBefore(state, landmine.channel, landmine.seconds) === 'in-play';
}

/**
 * A press at `nowSec` judged a note of `channel`: checks the mines that crossed the line behind it. The press holds the
 * lane, so they go off, but for one that crossed later, after a press that waited for a `#CONDITIONAL` block had let go.
 */
export function settleLandminesBehind(
  state: JudgeCoreState,
  channel: string,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config, landminePhases } = state;
  if (nowSec > (config.reversalSeconds ?? Number.POSITIVE_INFINITY)) return;
  const throughSeconds = Math.max(nowSec, state.advancedThroughSeconds);
  for (let index = state.landmineExpireCursor; index < config.landmineNotes.length; index += 1) {
    const landmine = config.landmineNotes[index]!;
    if (landmine.seconds > throughSeconds) return;
    if (landmine.judged || landmine.channel !== channel || landminePhases.get(landmine) !== 1) continue;
    if (waitsBehindNote(state, landmine)) return;
    const crossedLater = toJudgeUs(landmine.seconds) > toJudgeUs(nowSec);
    // Only one that left without going off is put back for a later press (`reopenRetiredLandmines`).
    const goesOff = !crossedLater || wasLaneDownAtUs(state, channel, toJudgeUs(landmine.seconds));
    landminePhases.set(landmine, goesOff ? 2 : 3);
    if (goesOff) detonateLandmine(state, landmine, nowSec, emit);
    else markLandmineJudged(state, landmine);
  }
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
  const untilUs = toJudgeUs(seconds);
  for (let index = start; index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (toJudgeUs(note.seconds) > untilUs) break;
    if (note.zone !== undefined || note.channel !== channel) continue;
    if (awaitsConditionalBlock(conditional, state.conditionalCursor, note)) found = 'undecided';
    else if (!note.judged) return 'in-play';
  }
  return found;
}
