import { firesBeforeTempoReversal } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import type { ChartInPlay } from './chart-in-play.ts';
import {
  conditionalClock,
  isConditionalSoundPlayed,
  nextConditionalSeconds,
  type ConditionalPlay,
} from './conditional-play.ts';
import { REALTIME_AUDIO_TRIGGER_EPSILON_SECONDS } from './engine-clock.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * The realtime audio of a play: time-sorted lists (volume changes, background sounds, AUTO play's note keysounds)
 * fired in order as the play reaches them.
 */

/** Walks a time-sorted list, firing each item once the reference time reaches it. */
export interface RealtimeAudioCursor<T = unknown> {
  /** Fires every item due by `referenceSeconds` (chart seconds), in order. */
  triggerUntil(referenceSeconds: number): void;
  /**
   * Moves the cursor to `referenceSeconds`, backwards or forwards (a seek): it starts over from the first item and passes
   * every item due by then, handing each to `passed` with how long ago it was due (to start what still sounds partway).
   * Without `passed` the items passed are fired, as {@link triggerUntil} fires them (state such as volume changes).
   */
  seek(referenceSeconds: number, passed?: (item: T, offsetSeconds: number) => void): void;
  /** Every item has fired. */
  readonly done: boolean;
}

/**
 * A cursor over `source` (sorted by `seconds`) that calls `fire` for each one due. `clamp` caps the reference time first
 * (AUTO play's keysounds freeze at an LR2 negative-BPM reversal, #134).
 */
export function createRealtimeAudioCursor<T extends { readonly seconds: number }>(
  source: readonly T[],
  fire: (item: T) => void,
  clamp?: (seconds: number) => number,
  conditional?: ConditionalPlay,
): RealtimeAudioCursor<T> {
  let index = 0;
  let items = source;
  const clock = conditionalClock(conditional);
  let revision = clock?.revision;
  // A branch at another tempo moves its own sounds past the ones of the other branches: the sounds still ahead go back
  // in time order.
  const reorder = (): void => {
    if (clock === undefined || revision === clock.revision) return;
    revision = clock.revision;
    const ahead = items.slice(index).sort((left, right) => left.seconds - right.seconds);
    items = [...items.slice(0, index), ...ahead];
  };
  const walk = (referenceSeconds: number, visit: (item: T, reference: number) => void): void => {
    // Below 0 while a play that starts before its chart leads in: nothing of the chart is due yet.
    const reference = clamp === undefined ? referenceSeconds : clamp(referenceSeconds);
    const safeReferenceSeconds = reference + REALTIME_AUDIO_TRIGGER_EPSILON_SECONDS;
    // Keep the first undecided sound in the queue, even within the audio clock's epsilon.
    const boundary = nextConditionalSeconds(conditional);
    reorder();
    while (index < items.length) {
      const item = items[index]!;
      if (
        item.seconds > safeReferenceSeconds ||
        (boundary !== undefined && toMicroseconds(item.seconds) >= toMicroseconds(boundary))
      ) {
        break;
      }
      visit(item, reference);
      index += 1;
    }
  };
  return {
    triggerUntil(referenceSeconds: number): void {
      walk(referenceSeconds, fire);
    },
    seek(referenceSeconds: number, passed?: (item: T, offsetSeconds: number) => void): void {
      index = 0;
      items = source;
      revision = undefined;
      walk(
        referenceSeconds,
        passed === undefined ? fire : (item, reference) => passed(item, Math.max(0, reference - item.seconds)),
      );
    },
    get done(): boolean {
      return index >= items.length;
    },
  };
}

/** An object of the chart the realtime audio takes at its time. */
interface TimedObject {
  readonly event: BeMusicEvent;
  readonly seconds: number;
}

/**
 * Whether a play sounds an object of the chart, or takes its volume change: not past an LR2 negative-BPM reversal, and
 * one of a `#CONDITIONAL` branch only where the branch is played, the 1P player's in a two-player play.
 */
function isPlayed(
  { event, seconds }: TimedObject,
  conditional: ConditionalPlay | undefined,
  { reversal }: Pick<ChartInPlay, 'reversal'>,
): boolean {
  return (
    firesBeforeTempoReversal(reversal, seconds, event.channel) && isConditionalSoundPlayed(conditional, event, seconds)
  );
}

/**
 * The cursor over a play's background sounds. `play` gets those the play sounds, and so does the `passed` of a seek. On a
 * chart with `#CONDITIONAL` blocks the play loop moves it after the judge, so a block it reaches has taken its branch.
 */
export function createBackgroundSoundCursor<T extends TimedObject>(
  sounds: readonly T[],
  conditional: ConditionalPlay | undefined,
  chartInPlay: Pick<ChartInPlay, 'reversal'>,
  play: (sound: T) => void,
): RealtimeAudioCursor<T> {
  const ifPlayed =
    <Rest extends unknown[]>(take: (sound: T, ...rest: Rest) => void) =>
    (sound: T, ...rest: Rest): void => {
      if (isPlayed(sound, conditional, chartInPlay)) take(sound, ...rest);
    };
  const cursor = createRealtimeAudioCursor(sounds, ifPlayed(play), undefined, conditional);
  return {
    triggerUntil: (seconds) => cursor.triggerUntil(seconds),
    seek: (seconds, passed) => cursor.seek(seconds, passed && ifPlayed(passed)),
    get done() {
      return cursor.done;
    },
  };
}

/**
 * The cursor over a chart's volume changes. Those of a `#CONDITIONAL` branch apply only where it is played, the 1P
 * player's in a two-player play. The changes behind a block wait for its branch and then apply before anything else
 * sounds, up to where the cursor was last sent.
 */
export function createVolumeChangeCursor<T extends TimedObject>(
  changes: readonly T[],
  conditional: ConditionalPlay | undefined,
  chartInPlay: Pick<ChartInPlay, 'reversal'>,
  apply: (change: T) => void,
): RealtimeAudioCursor<T> {
  const cursor = createRealtimeAudioCursor(
    changes,
    (change) => {
      if (isPlayed(change, conditional, chartInPlay)) apply(change);
    },
    undefined,
    conditional,
  );
  if (conditional === undefined || changes.length === 0) return cursor;
  let reachedSeconds = Number.NEGATIVE_INFINITY;
  conditional.onBranchTaken = () => cursor.triggerUntil(reachedSeconds);
  return {
    triggerUntil(seconds) {
      reachedSeconds = seconds;
      cursor.triggerUntil(seconds);
    },
    seek(seconds, passed) {
      reachedSeconds = seconds;
      cursor.seek(seconds, passed);
    },
    get done() {
      return cursor.done;
    },
  };
}
