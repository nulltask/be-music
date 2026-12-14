import { describe, expect, test } from 'vite-plus/test';
import { runOpenGroups } from './open-groups.ts';

/** Runs `groups`, each item taking `delay(item)` ms, and records the groups with items started and not all finished. */
async function trace(groups: number[][], open: number, perGroup: number, delay: (item: number) => number) {
  const left = groups.map((items) => items.length);
  const groupOf = new Map(groups.flatMap((items, group) => items.map((item) => [item, group] as const)));
  const opened = new Set<number>();
  let maxOpen = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const started: number[] = [];
  await runOpenGroups(groups, open, perGroup, async (item) => {
    const group = groupOf.get(item)!;
    opened.add(group);
    maxOpen = Math.max(maxOpen, opened.size);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    started.push(item);
    await new Promise((resolve) => setTimeout(resolve, delay(item)));
    inFlight -= 1;
    left[group]! -= 1;
    if (left[group] === 0) opened.delete(group);
  });
  return { maxOpen, maxInFlight, started };
}

describe('runOpenGroups', () => {
  test('keeps at most `open` groups started and unfinished, however many items could run', async () => {
    const groups = Array.from({ length: 6 }, (_, group) => Array.from({ length: 4 }, (_, n) => group * 10 + n));
    // The first item of each group is slow, as a conversion can be, so a group stays open while the others go on.
    const { maxOpen, maxInFlight, started } = await trace(groups, 2, 100, (item) => (item % 10 === 0 ? 20 : 1));
    expect(maxOpen).toBe(2);
    expect(maxInFlight).toBe(8);
    expect(new Set(started)).toEqual(new Set(groups.flat()));
  });

  test('starts the groups in their order and runs at most `perGroup` items of a group at once', async () => {
    const groups = [
      [1, 2, 3, 4, 5],
      [6, 7],
      [8, 9, 10],
    ];
    const { maxOpen, maxInFlight, started } = await trace(groups, 1, 2, () => 1);
    expect(maxOpen).toBe(1);
    expect(maxInFlight).toBe(2);
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('passes over empty groups', async () => {
    const { started } = await trace([[], [1], [], [2, 3]], 2, 4, () => 0);
    expect(new Set(started)).toEqual(new Set([1, 2, 3]));
    expect(started).toHaveLength(3);
  });
});
