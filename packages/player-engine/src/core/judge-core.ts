import { advanceJudgeConditionalBlocks } from './judge-core-conditional.ts';
import { createJudgedZoneStates } from './judge-core-zone.ts';
import { startConditionalPlay } from './conditional-play.ts';
import type { ReplayInputEvent } from '../replay/format.ts';
import { createPlugoutLaneSoundState } from './plugout-lane-sound.ts';
import {
  advanceJudgeState,
  advanceJudgeStateThrough,
  finishJudgeState,
  nextTimedJudgmentUs,
} from './judge-core-advance.ts';
import { markScorableJudged, markLandmineJudged, markInvisibleJudged } from './judge-core-score.ts';
import { handleLanePress, handleLaneRelease, resolveAnyKeyPressChannels } from './judge-core-press.ts';
import { AnyKeyRoutes, anyKeyRouteKeys } from './any-key.ts';
import {
  createInputSourceLookup,
  inputSourceKey,
  type IdentifiedInputSource,
  type InputSource,
} from './input-source.ts';
import {
  type JudgeCoreConfig,
  type JudgeCoreEffect,
  type JudgeCoreEffectSink,
  type JudgeCoreInput,
  type JudgeCoreScore,
  type JudgeCoreState,
} from './judge-core-types.ts';

/**
 * The deterministic judge core of manual play.
 *
 * Everything that decides a judgment — note selection, the ruleset windows, long-note holds and tails, the HCN gauge
 * ticks, mines, auto-scratch, misses, combo, score and gauge — lives in a {@link JudgeCoreState} that only
 * {@link runJudgeCoreStep} changes. A step takes one {@link JudgeCoreInput} stamped with chart time (and the
 * millisecond domain the release margins run in) and reports what happened as {@link JudgeCoreEffect}s, in order.
 * It takes key-state input only: lanes are down exactly between their `hold` and `release`. A driver whose input
 * reports no key releases infers them before they reach the core (`play-key-inference.ts`).
 * The core never reads a clock, never touches audio, the UI or the log, and never schedules anything: the same
 * state and the same inputs always produce the same effects. Drivers own the rest:
 *
 * - live play (`manualPlay`) steps it from the playback clock once per frame and on every key event;
 * - a replay steps it from one judgment instant to the next, merged with the recorded inputs ({@link advanceJudgeCoreReplay}),
 *   so its judgments do not depend on tick timing or `speed`.
 *
 * Effects are delivered synchronously through a sink, so a driver that reads the shared {@link JudgeCoreState.summary}
 * while handling one (the no-TUI state logger does) sees it exactly as it was when the effect was produced.
 */

export * from './judge-core-types.ts';
export {
  clampToReversal,
  isJudgingClosed,
  maxJudgeReachSeconds,
  noteOwesTailMiss,
  toJudgeClock,
} from './judge-core-score.ts';
export { resolveLandmineExplosionEvent, resolveLandmineSampleKey } from './judge-core-advance.ts';
export { hasPressCandidate, resolveAnyKeyPressChannels } from './judge-core-press.ts';

function countUnjudged(notes: readonly { judged?: boolean }[]): number {
  let count = 0;
  for (const note of notes) if (note.judged !== true) count += 1;
  return count;
}

/** Builds the initial judge state of a play. */
export function createJudgeCoreState(config: JudgeCoreConfig, score: JudgeCoreScore): JudgeCoreState {
  const scorableNoteSecondsByChannel = new Map<string, number[]>();
  for (const note of config.scorableNotes) {
    // A judged FREE ZONE's note is no reference for an empty POOR: no press is judged against it.
    if (note.zone !== undefined) continue;
    const noteTimes = scorableNoteSecondsByChannel.get(note.channel);
    if (noteTimes) {
      noteTimes.push(note.seconds);
    } else {
      scorableNoteSecondsByChannel.set(note.channel, [note.seconds]);
    }
  }
  const judgedZones = createJudgedZoneStates(config);
  // The notes of `#CONDITIONAL` branches not in play start judged, so they are not among the notes left to judge.
  const conditionalCursor = config.conditional === undefined ? 0 : startConditionalPlay(config.conditional, config);
  const state: JudgeCoreState = {
    config,
    summary: score.summary,
    scoreTracker: score.scoreTracker,
    applyGaugeJudge: score.applyGaugeJudge,
    applyGaugeDelta: score.applyGaugeDelta,
    applyGaugeTick: score.applyGaugeTick,
    drainGaugeToZero: score.drainGaugeToZero,
    combo: 0,
    heldChannels: new Set(),
    activeLongNotes: new Map(),
    longNoteSettleMs: new Map(),
    longHoldReleaseSeconds: new Map(),
    laneHolds: new Map(),
    anyKeyRoutes: new AnyKeyRoutes(),
    advancedThroughSeconds: 0,
    settledThroughSeconds: Number.NEGATIVE_INFINITY,
    pendingAutoScratchLongNotes: [],
    autoScratchNotes: config.autoScratch
      ? config.scorableNotes.filter((note) => (config.autoScratchChannels ?? config.scratchChannels).has(note.channel))
      : [],
    scorableNoteSecondsByChannel,
    autoScratchCursor: 0,
    scorableMissCursor: 0,
    landmineExpireCursor: 0,
    landminePhases: new Map(),
    hcnPassing: new Map(),
    invisibleExpireCursor: 0,
    // The notes not judged yet: all of them, but for a core that takes the lanes over partway (`PlayJudge.setAutoPlay`).
    remainingScorableNotes: countUnjudged(config.scorableNotes),
    remainingLandmineNotes: countUnjudged(config.landmineNotes),
    remainingInvisibleNotes: countUnjudged(config.invisibleNotes),
    ...(config.ruleset.laneSound === 'plugout' ? { plugoutLaneSounds: createPlugoutLaneSoundState() } : {}),
    ...(judgedZones !== undefined
      ? { judgedZones, judgedZoneByNote: new Map(judgedZones.map((zone) => [zone.note, zone])) }
      : {}),
    judgedZoneCursor: 0,
    conditionalCursor,
  };
  const from = config.practiceFromSeconds;
  if (from === undefined || !Number.isFinite(from)) return state;
  // The `#CONDITIONAL` blocks passed take their branches first, by the values of a play that has judged nothing: that
  // brings the notes of those branches into play, and the ones before the start are skipped with the rest. A start at 0
  // skips nothing but can pass a block there, whose sounds a seek then starts by its branch.
  advanceJudgeConditionalBlocks(state, from);
  if (from > 0) {
    for (const note of config.scorableNotes) {
      if (note.seconds < from) {
        markScorableJudged(state, note);
        // Hide a skipped long note even when its tail lies after the practice start.
        note.visibleUntilBeat = note.beat;
      }
    }
    for (const note of config.landmineNotes) if (note.seconds < from) markLandmineJudged(state, note);
    for (const note of config.invisibleNotes) if (note.seconds < from) markInvisibleJudged(state, note);
    state.advancedThroughSeconds = from;
    state.settledThroughSeconds = from;
  }
  return state;
}

/**
 * The keys an input is held and routed by: its source's key when it named one, else its tokens. A live play and a
 * replay of it name the same sources, so their lane holds and ANY KEY routes agree.
 */
function inputKeys(tokens: readonly string[] | undefined, source: InputSource | undefined): readonly string[] {
  return source === undefined ? (tokens ?? []) : [inputSourceKey(source)];
}

/**
 * The instant a key event stamped `atSec` is judged and recorded at: its own, or right after the last timed judgment a
 * live play already settled when that lies later. A key event can reach the engine after a tick that ran past its stamp.
 * What the tick settled stays settled, as in LR2 and beatoraja, so the event comes after it here and in the replay.
 */
export function resolveInputSeconds(state: JudgeCoreState, atSec: number): number {
  return Math.max(atSec, state.settledThroughSeconds);
}

/**
 * Brings the judge to a key event before it is applied, and returns the event at the instant it is judged at
 * ({@link resolveInputSeconds}). A live play drains an event after its last `advance`, so timed judgments due before it
 * can still be open: they come first in time and settle here. An event stamped before that `advance` finds nothing
 * settled in between, so the judge goes back to it, and what the event itself makes due is settled from there. A replay
 * has already advanced to the event.
 */
function settleBeforeInput<Input extends { nowSec: number; nowMs: number }>(
  state: JudgeCoreState,
  input: Input,
  emit: JudgeCoreEffectSink,
): Input {
  const msPerSecond = state.config.judgeMsPerChartSecond;
  const atSec = resolveInputSeconds(state, input.nowSec);
  if (atSec > state.advancedThroughSeconds) advanceJudgeStateThrough(state, atSec, atSec * msPerSecond, emit);
  else state.advancedThroughSeconds = atSec;
  return atSec === input.nowSec
    ? input
    : { ...input, nowSec: atSec, nowMs: input.nowMs + (atSec - input.nowSec) * msPerSecond };
}

/** Applies one input to the state, delivering the effects to `emit` in the order they happen. */
export function runJudgeCoreStep(state: JudgeCoreState, step: JudgeCoreInput, emit: JudgeCoreEffectSink): void {
  const input = step.kind === 'press' || step.kind === 'release' ? settleBeforeInput(state, step, emit) : step;
  switch (input.kind) {
    case 'advance':
      advanceJudgeStateThrough(state, input.nowSec, input.nowMs, emit);
      return;
    case 'press':
      if (input.spin !== undefined)
        emit({ kind: 'ui', command: { kind: 'scratch-spin', channels: [...input.channels], spin: input.spin } });
      if (state.config.anyKey === true) {
        pressAnyKey(state, input, emit);
        return;
      }
      handleLanePress(
        state,
        input.channels,
        inputKeys(input.tokens, input.source),
        input.nowMs,
        input.nowSec,
        emit,
        input.channels,
        input.source,
        input.spin,
        input.code,
      );
      return;
    case 'hold':
      holdLanes(
        state,
        state.config.anyKey === true
          ? state.anyKeyRoutes.routedLanes(anyKeyRouteKeys(inputKeys(input.tokens, input.source), input.channels))
          : input.channels,
        input.inferred === true,
        emit,
      );
      return;
    case 'release': {
      const keyed = { ...input, tokens: inputKeys(input.tokens, input.source) };
      if (state.config.anyKey === true) {
        const keys = anyKeyRouteKeys(keyed.tokens, input.channels);
        handleLaneRelease(
          state,
          { ...keyed, channels: state.anyKeyRoutes.release(keys, input.channels) },
          emit,
          input.channels,
        );
        return;
      }
      handleLaneRelease(state, keyed, emit);
      return;
    }
    case 'finish':
      finishJudgeState(state, input.totalSeconds, emit);
      return;
  }
}

/** Holds `channels` down until their release; `inferred` holds show no lane cue. */
function holdLanes(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  inferred: boolean,
  emit: JudgeCoreEffectSink,
): void {
  for (const channel of channels) {
    state.heldChannels.add(channel);
    if (!inferred) {
      emit({ kind: 'ui', command: { kind: 'press-lane', channel } });
    }
  }
}

/**
 * An ANY KEY press (#751): routed to the lane of the nearest note in reach (`resolveAnyKeyPressChannels`), which its keys
 * then hold down until they come up. The key's own `hold` may arrive before the press (a replay) or after it (live
 * input), so the press holds the routed lane itself and a `hold` holds only lanes its keys were already routed to. The
 * replay records the keys' own lanes, so a simulation routes the press again.
 */
function pressAnyKey(
  state: JudgeCoreState,
  input: Extract<JudgeCoreInput, { kind: 'press' }>,
  emit: JudgeCoreEffectSink,
): void {
  const lanes = resolveAnyKeyPressChannels(state, input.channels, input.nowSec);
  const keys = inputKeys(input.tokens, input.source);
  state.anyKeyRoutes.route(anyKeyRouteKeys(keys, input.channels), lanes);
  holdLanes(state, lanes, false, emit);
  handleLanePress(
    state,
    lanes,
    keys,
    input.nowMs,
    input.nowSec,
    emit,
    input.channels,
    input.source,
    input.spin,
    input.code,
  );
}

/** {@link runJudgeCoreStep} collecting the effects into an array — `step(state, input) → effects`. */
export function stepJudgeCore(state: JudgeCoreState, input: JudgeCoreInput): JudgeCoreEffect[] {
  const effects: JudgeCoreEffect[] = [];
  runJudgeCoreStep(state, input, (effect) => {
    effects.push(effect);
  });
  return effects;
}

/** True once nothing is left to judge: every note resolved and no long note or auto-scratch tail outstanding. */
export function isJudgeCoreSettled(state: JudgeCoreState): boolean {
  return (
    state.remainingScorableNotes === 0 &&
    state.remainingLandmineNotes === 0 &&
    state.remainingInvisibleNotes === 0 &&
    state.pendingAutoScratchLongNotes.length === 0 &&
    state.activeLongNotes.size === 0
  );
}

/**
 * Maps key tokens onto the lanes they press, dropping auto-played scratch lanes. Fills and returns `buffer`, which is
 * cleared first — the result is only valid until the next call with the same buffer.
 */
export function resolveJudgeInputChannels(
  config: Pick<JudgeCoreConfig, 'autoScratch' | 'scratchChannels' | 'autoScratchChannels'>,
  inputTokenToChannels: ReadonlyMap<string, readonly string[]>,
  buffer: Set<string>,
  tokens: readonly string[],
  additionalTokens?: readonly string[],
): Set<string> {
  buffer.clear();
  const collect = (list: readonly string[]): void => {
    for (const token of list) {
      const mapped = inputTokenToChannels.get(token);
      if (!mapped) {
        continue;
      }
      mapped.forEach((channel) => buffer.add(channel));
    }
  };
  collect(tokens);
  if (additionalTokens && additionalTokens.length > 0) {
    collect(additionalTokens);
  }
  if (config.autoScratch) {
    for (const channel of buffer) {
      if ((config.autoScratchChannels ?? config.scratchChannels).has(channel)) {
        buffer.delete(channel);
      }
    }
  }
  return buffer;
}

// ---- replay ---------------------------------------------------------------------------------------------------

/** A recorded input stream being re-driven through the core. */
export interface JudgeCoreReplay {
  readonly events: readonly ReplayInputEvent[];
  /** The source each event's id names (`play.inputSources`); `undefined` for an id the table does not hold. */
  readonly sourceOf: (id: number | undefined) => InputSource | undefined;
  cursor: number;
  /** The chart second the judge state has been advanced to. */
  judgedThroughSeconds: number;
  /** The same instant in whole microseconds. */
  judgedThroughUs: number;
}

/** Sorts a replay's inputs into replay order; `sources` is its `play.inputSources` table. */
export function createJudgeCoreReplay(
  inputs: readonly ReplayInputEvent[],
  sources?: readonly IdentifiedInputSource[],
): JudgeCoreReplay {
  return {
    events: [...inputs].sort((left, right) => left.timeUs - right.timeUs || left.seq - right.seq),
    sourceOf: createInputSourceLookup(sources),
    cursor: 0,
    judgedThroughSeconds: Number.NEGATIVE_INFINITY,
    judgedThroughUs: Number.NEGATIVE_INFINITY,
  };
}

function processReplayEventsUntil(
  state: JudgeCoreState,
  replay: JudgeCoreReplay,
  untilSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  while (replay.cursor < replay.events.length) {
    const event = replay.events[replay.cursor]!;
    const eventSec = event.timeUs / 1_000_000;
    if (eventSec > untilSec) break;
    replay.cursor += 1;
    const channels = new Set(event.channels);
    if (config.autoScratch) {
      for (const channel of channels) {
        if ((config.autoScratchChannels ?? config.scratchChannels).has(channel)) {
          channels.delete(channel);
        }
      }
    }
    if (channels.size === 0) continue;
    const eventMs = eventSec * config.judgeMsPerChartSecond;
    const source = replay.sourceOf(event.source);
    // An event whose source the table does not hold is keyed by its id, so its press and release still pair up.
    const tokens = source === undefined ? [`#${event.source}`] : [];
    if (event.action === 'down') {
      runJudgeCoreStep(state, { kind: 'hold', channels, tokens, ...(source !== undefined ? { source } : {}) }, emit);
      emit({ kind: 'input-time', seconds: eventSec });
      runJudgeCoreStep(
        state,
        {
          kind: 'press',
          channels,
          tokens,
          nowSec: eventSec,
          nowMs: eventMs,
          ...(source !== undefined ? { source } : {}),
          ...(event.spin !== undefined ? { spin: event.spin } : {}),
          ...(event.code !== undefined ? { code: event.code } : {}),
        },
        emit,
      );
    } else {
      runJudgeCoreStep(
        state,
        {
          kind: 'release',
          channels,
          tokens,
          nowSec: eventSec,
          nowMs: eventMs,
          ...(source !== undefined ? { source } : {}),
          ...(event.inferred === true ? { inferred: true } : {}),
          ...(event.code !== undefined ? { code: event.code } : {}),
        },
        emit,
      );
    }
  }
}

/**
 * Advances a replay's judge state up to `untilSec`, stepping from one instant to the next: to each replay event's own
 * microsecond, and to the microsecond after each timed judgment ({@link nextTimedJudgmentUs}) — a tail, a miss
 * deadline, an AUTO SCRATCH note, a mine check — so every step settles the judgments of exactly one instant, in the
 * order the replay simulator settles them. The state is stepped to each event's instant BEFORE the event is applied,
 * so a release resolves its long note before a later press on that lane can refresh the hold, and misses, tails and
 * presses reach the gauge in chart-time order — the gauge clamps at its bounds, so the order of judgments is part of
 * the result. The steps depend only on the chart and the inputs, never on how the calls are spaced.
 */
export function advanceJudgeCoreReplay(
  state: JudgeCoreState,
  replay: JudgeCoreReplay,
  untilSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const msPerSecond = state.config.judgeMsPerChartSecond;
  const untilUs = Math.round(untilSec * 1e6);
  for (;;) {
    const nextEvent = replay.events[replay.cursor];
    const nextEventUs = nextEvent === undefined ? Number.POSITIVE_INFINITY : nextEvent.timeUs;
    const stepUs = Math.min(nextEventUs, nextTimedJudgmentUs(state, replay.judgedThroughUs) + 1);
    if (!(stepUs <= untilUs)) {
      if (untilUs > replay.judgedThroughUs) {
        replay.judgedThroughUs = untilUs;
        replay.judgedThroughSeconds = untilSec;
      }
      return;
    }
    const stepSec = stepUs / 1e6;
    advanceJudgeState(state, stepSec, stepSec * msPerSecond, emit);
    replay.judgedThroughUs = stepUs;
    replay.judgedThroughSeconds = stepSec;
    if (nextEventUs <= stepUs) {
      processReplayEventsUntil(state, replay, stepSec, emit);
    }
  }
}
