import type { SimLane, SimMine, SimNote } from './simulate-lane.ts';

/** The replay simulator's judgments that fall due with time, and the order they are made in. */

/** At one instant: tails, then auto notes, then misses, then mines. */
const TIMED_EVENT_ORDER = {
  'ln-complete': 0,
  'hold-deadline': 0,
  'release-settle': 0,
  'hcn-tick': 0.5,
  auto: 1,
  miss: 2,
  mine: 3,
  'mine-settle': 3,
  'mines-behind': 3,
  'late-mines': 3,
} as const;

/** A judgment that falls due on `lane` at chart µs `timeUs`. */
export interface TimedEvent {
  timeUs: number;
  kind: keyof typeof TIMED_EVENT_ORDER;
  lane: SimLane;
  note?: SimNote;
  mine?: SimMine;
  gain?: boolean;
}

/**
 * Sorts by time. One instant settles tails first, then auto notes, then misses, then mines, each in channel order: the
 * order the engine's judge core settles them in.
 */
export function compareTimedEvents(left: TimedEvent, right: TimedEvent): number {
  return (
    left.timeUs - right.timeUs ||
    TIMED_EVENT_ORDER[left.kind] - TIMED_EVENT_ORDER[right.kind] ||
    (left.lane.channel < right.lane.channel ? -1 : left.lane.channel > right.lane.channel ? 1 : 0)
  );
}

/**
 * Adds to `events` when the long note `lane` holds falls due before `untilUs`. `clockUs` is the same instant on the
 * running clock, which goes on past an LR2 reversal: the margin of a release runs on with it, as the engine's does.
 */
export function addHoldEvents(events: TimedEvent[], lane: SimLane, untilUs: number, clockUs: number): void {
  const { hold } = lane;
  if (hold === undefined) return;
  const { note, pendingRelease } = hold;
  if (hold.tailMissDeadlineUs < untilUs)
    events.push({ timeUs: hold.tailMissDeadlineUs, kind: 'hold-deadline', lane, note });
  if (pendingRelease !== undefined && pendingRelease.atUs < clockUs)
    events.push({ timeUs: pendingRelease.atUs, kind: 'release-settle', lane, note });
  // An LN held to its tail confirms its deferred head judgment there, in time order with everything else.
  if (note.longStyle === 1 && note.endTimeUs! < untilUs)
    events.push({ timeUs: note.endTimeUs!, kind: 'ln-complete', lane, note });
}
