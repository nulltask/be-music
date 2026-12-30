import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { PlayResult } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { resolveResultAssignedLane } from './result-lanes.ts';

const LANES = ['11', '12', '13', '14', '15', '18', '19'];

/** A 7 KEY play whose `n`-th lane shows the chart's lane `from[n]`. */
function result(from: readonly number[], play: object, more: Partial<PlayResult> = {}): PlayResult {
  const notes = from.map((lane, index) => ({
    channel: LANES[index],
    ...(lane !== index + 1 ? { sourceChannel: LANES[lane - 1] } : {}),
  }));
  const replay = { chart: { laneMode: '7 KEY SP', notes }, play } as unknown as BeMusicReplay;
  return { replay, ...more } as PlayResult;
}

const assigned = (of: PlayResult) => [450, 451, 452, 456, 459, 460].map((id) => resolveResultAssignedLane(id, of));

describe('resolveResultAssignedLane', () => {
  it("shows the chart's lane under each key of a play with a lane option", () => {
    const random = result([3, 1, 2, 4, 5, 6, 7], { randomLane: { p1: 'RANDOM' } });
    expect(assigned(random)).toEqual([3, 1, 2, 7, 0, 0]);
    expect(resolveResultAssignedLane(42, random)).toBeUndefined();
  });

  it('shows none without a lane option, after 7 TO 9, on a course and without a replay', () => {
    const none = [0, 0, 0, 0, 0, 0];
    const lanes = [3, 1, 2, 4, 5, 6, 7];
    expect(assigned(result(lanes, {}))).toEqual(none);
    expect(
      assigned(
        result(lanes, {
          randomLane: { p1: 'RANDOM' },
          sevenToNine: { pattern: 1, type: 0, thresholdBPM: 120, applied: true },
        }),
      ),
    ).toEqual(none);
    expect(assigned({} as PlayResult)).toEqual(none);
  });

  it('shows each lane under its own key for a draw that moved none, played back or not', () => {
    for (const more of [{}, { fromReplay: true }]) {
      const drawn = result([1, 2, 3, 4, 5, 6, 7], { randomLane: { p1: 'RANDOM' } }, more);
      expect(assigned(drawn)).toEqual([1, 2, 3, 7, 0, 0]);
    }
  });
});
