import { describe, expect, test } from 'vite-plus/test';
import { drawBranchLanes, resolveLaneBranchPath, type LaneBranchBlock, type LaneBranchPath } from './lane-branches.ts';
import type { SRandomNote } from './lane-random.ts';

const note = (channel: string, timeMs: number, endTimeMs?: number): SRandomNote => ({
  channel,
  timeMs,
  kind: 'note',
  ...(endTimeMs !== undefined ? { endTimeMs } : {}),
});
/** The path of an object in branch `branch` of `block`, and of the branches that one is nested in. */
const branch = (...steps: Array<[block: number, branch: number]>): LaneBranchPath => new Map(steps);
const always = branch();

/** Draws with a stub that numbers the objects it is given, and returns those objects and every object's number. */
function group(objects: Array<[SRandomNote, LaneBranchPath]>, capacity: number, lanes = ['11', '12', '13', '14']) {
  let drawn: readonly SRandomNote[] = [];
  const numbers = drawBranchLanes(
    objects.map(([object]) => object),
    objects.map(([, path]) => path),
    { lanes, capacity },
    (notes) => {
      drawn = notes;
      return notes.map((_, index) => String(index));
    },
  );
  return { drawn, numbers };
}

/** The most of `notes` on a lane at one time, a tail's row included. */
function peak(notes: readonly SRandomNote[]): number {
  return Math.max(
    ...notes.map(
      ({ timeMs }) =>
        notes.filter((other) => other.timeMs <= timeMs && (other.endTimeMs ?? other.timeMs) >= timeMs).length,
    ),
  );
}

describe('resolveLaneBranchPath', () => {
  const blocks: LaneBranchBlock[] = [
    { seconds: 2, defaultBranch: 1 },
    { seconds: 4, defaultBranch: 2, parent: { block: 0, branch: 0 } },
    { seconds: 4, defaultBranch: 1, parent: { block: 0, branch: 1 } },
  ];

  test('an object outside every block is always in play', () => {
    expect(resolveLaneBranchPath(undefined, 9, blocks)).toEqual(new Map());
  });

  test("from its block's time an object needs its branch, and those that branch is nested in", () => {
    expect(resolveLaneBranchPath({ block: 0, branch: 0 }, 2, blocks)).toEqual(new Map([[0, 0]]));
    expect(resolveLaneBranchPath({ block: 1, branch: 0 }, 4, blocks)).toEqual(
      new Map([
        [1, 0],
        [0, 0],
      ]),
    );
  });

  test("before its block's time a #DEFAULT object is in play and another branch's never is", () => {
    expect(resolveLaneBranchPath({ block: 0, branch: 1 }, 1.9, blocks)).toEqual(new Map());
    expect(resolveLaneBranchPath({ block: 0, branch: 0 }, 1.9, blocks)).toBeUndefined();
    // A nested block's default is in play before the block only where the branch it is in is.
    expect(resolveLaneBranchPath({ block: 2, branch: 1 }, 3, blocks)).toEqual(new Map([[0, 1]]));
    expect(resolveLaneBranchPath({ block: 1, branch: 1 }, 3, blocks)).toBeUndefined();
  });

  test("compares an object with its block in the judge's microseconds, as play does", () => {
    const rounded: LaneBranchBlock[] = [{ seconds: 5.333334, defaultBranch: 1 }];
    expect(resolveLaneBranchPath({ block: 0, branch: 0 }, 5.3333336, rounded)).toEqual(new Map([[0, 0]]));
    expect(resolveLaneBranchPath({ block: 0, branch: 1 }, 5.3333336, rounded)).toEqual(new Map([[0, 1]]));
    expect(resolveLaneBranchPath({ block: 0, branch: 0 }, 5.333333, rounded)).toBeUndefined();
  });

  test('an object of a block the chart does not have is never in play', () => {
    expect(resolveLaneBranchPath({ block: 7, branch: 0 }, 9, blocks)).toBeUndefined();
  });
});

describe('drawBranchLanes', () => {
  test('a row that fits its lanes shares none', () => {
    const { drawn, numbers } = group(
      [
        [note('11', 0), branch([0, 0])],
        [note('11', 0), branch([0, 1])],
        [note('12', 0), always],
      ],
      3,
    );
    expect(drawn).toHaveLength(3);
    expect(numbers).toEqual(['0', '1', '2']);
  });

  test("a row too full shares lanes between branches, a source lane's own notes first", () => {
    const { drawn, numbers } = group(
      [
        [note('11', 0), branch([0, 0])],
        [note('12', 0), branch([0, 0])],
        [note('12', 0), branch([0, 1])],
        [note('13', 0), branch([0, 1])],
        [note('14', 0), always],
      ],
      3,
    );
    expect(drawn).toHaveLength(3);
    expect(numbers[1]).toBe(numbers[2]);
    expect(numbers[0]).toBe(numbers[3]);
    expect(new Set(numbers).size).toBe(3);
  });

  test('two blocks in play at one time share no lane with each other', () => {
    const { numbers } = group(
      [
        [note('11', 0, 100), branch([0, 0])],
        [note('12', 0, 100), branch([0, 1])],
        [note('13', 50), branch([1, 0])],
        [note('14', 50), branch([1, 1])],
      ],
      2,
    );
    expect(numbers[0]).toBe(numbers[1]);
    expect(numbers[2]).toBe(numbers[3]);
    expect(numbers[0]).not.toBe(numbers[2]);
  });

  test('an object no play shows takes no lane from the others', () => {
    const { numbers } = group(
      [
        [note('11', 0), always],
        [note('12', 0), always],
        [note('13', 0), undefined],
      ],
      2,
    );
    expect(numbers[0]).not.toBe(numbers[1]);
  });

  test("a shared lane is held until the last of its long notes' tails", () => {
    const { drawn, numbers } = group(
      [
        [note('11', 0, 100), branch([0, 0])],
        [{ ...note('11', 50, 300), beat: 1, endBeat: 6 }, branch([0, 1])],
        [note('12', 50), always],
      ],
      2,
    );
    expect(numbers[0]).toBe(numbers[1]);
    expect(drawn[0]).toMatchObject({ channel: '11', timeMs: 0, endTimeMs: 300, endBeat: 6 });
    expect(drawn).toHaveLength(2);
  });

  test('held long notes change places to make room for a note every branch shows', () => {
    // At 500 each branch holds one long note, on different lanes; only by pairing those is a lane free for the note.
    const objects: Array<[SRandomNote, LaneBranchPath]> = [
      [note('11', 0, 200), branch([0, 0])],
      [note('12', 0, 1000), branch([0, 0])],
      [note('11', 0, 1000), branch([0, 1])],
      [note('12', 0, 200), branch([0, 1])],
      [note('13', 500), always],
    ];
    const { drawn, numbers } = group(objects, 2);
    expect(peak(drawn)).toBe(2);
    expect(numbers[1]).toBe(numbers[2]);
    expect(numbers[4]).not.toBe(numbers[1]);
  });

  test('a row one play fills past its lanes is left to the option to refuse', () => {
    const { drawn } = group(
      [
        [note('11', 0), always],
        [note('12', 0), always],
        [note('13', 0), branch([0, 0])],
        [note('14', 0), branch([0, 1])],
      ],
      2,
    );
    expect(peak(drawn)).toBeGreaterThan(2);
  });

  test('hidden objects and other lanes pass through on their own', () => {
    const { drawn } = group(
      [
        [note('16', 0), branch([0, 0])],
        [{ ...note('12', 0), kind: 'invisible' }, branch([0, 1])],
        [note('11', 0), branch([0, 0])],
        [note('12', 0), branch([0, 1])],
      ],
      1,
    );
    expect(drawn.map(({ channel, kind }) => `${channel} ${kind}`)).toEqual(['16 note', '12 invisible', '11 note']);
  });
});
