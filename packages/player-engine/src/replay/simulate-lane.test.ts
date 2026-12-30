import { diffArrangedNotes } from './arranged-notes.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { ReplayChart, ReplayNote } from './format.ts';
import { blockAheadUs, compareLaneNotes, isAwaited, isInView, placeReplayNotes } from './simulate-lane.ts';

const BLOCK_US = 2_000_000;

function note(channel: string, timeUs: number, rest: Partial<ReplayNote> = {}): ReplayNote {
  return { channel, type: 'normal', timeUs, ...rest };
}

/** The places of `chart`, whose play laid out `arranged` where a branch changed the notes. */
function placesOf(chart: Partial<ReplayChart>, arranged?: ReplayNote[]) {
  const { notes = [] } = chart;
  const arrangedNotes = arranged && diffArrangedNotes(notes, arranged);
  return placeReplayNotes({ notes, ...chart, arrangedNotes } as ReplayChart).map(
    ({ note: { channel, timeUs }, taken, entry }) => ({
      at: `${channel}@${timeUs / 1000}`,
      taken,
      ...(entry !== undefined ? { entry } : {}),
    }),
  );
}

describe('placeReplayNotes', () => {
  test('leaves the notes of a chart without blocks alone', () => {
    expect(placesOf({ notes: [note('11', 1_000_000)] })).toEqual([{ at: '11@1000', taken: true }]);
  });

  test('tells when a block brings its notes in, and until when it leaves the others', () => {
    const conditionalBlocks = [{ timeUs: BLOCK_US, defaultBranch: 2, branch: 0 }];
    const notes = [
      note('11', 1_000_000),
      note('12', 2_100_000, { conditional: { block: 0, branch: 0 } }),
      note('13', 2_100_000, { conditional: { block: 0, branch: 1 } }),
      note('14', 2_100_000, { conditional: { block: 0, branch: 2 } }),
    ];
    expect(placesOf({ notes, conditionalBlocks })).toEqual([
      { at: '11@1000', taken: true },
      { at: '12@2100', taken: true, entry: { fromUs: BLOCK_US, blockUs: BLOCK_US } },
      { at: '13@2100', taken: false, entry: { fromUs: BLOCK_US, blockUs: BLOCK_US, untilUs: BLOCK_US } },
      { at: '14@2100', taken: false, entry: { fromUs: -Infinity, blockUs: BLOCK_US, untilUs: BLOCK_US } },
    ]);
    // The judge never gets to a block past an LR2 negative-BPM reversal.
    expect(placesOf({ notes, conditionalBlocks, reversalTimeUs: 1_500_000 })).toEqual([
      { at: '11@1000', taken: true },
      { at: '12@2100', taken: true, entry: { fromUs: BLOCK_US } },
    ]);
  });

  test('waits for a note that left its place while a later block can bring it back', () => {
    const conditionalBlocks = [
      { timeUs: BLOCK_US, defaultBranch: 1, branch: 0 },
      { timeUs: 3_000_000, defaultBranch: 1, branch: 1 },
    ];
    const left = note('11', 3_400_000, { conditional: { block: 0, branch: 1 }, decidingBlock: 1 });
    const chart = { notes: [left, note('12', 3_400_000, { decidingBlock: 1 })], conditionalBlocks };
    const entry = { fromUs: -Infinity, blockUs: 3_000_000 };
    const leaves = { ...entry, tagUs: BLOCK_US, untilUs: BLOCK_US, awaitedUntilUs: Infinity };
    expect(placesOf(chart)).toEqual([
      { at: '11@3400', taken: false, entry: leaves },
      { at: '12@3400', taken: true, entry },
    ]);
    const isWaitedFor = (atUs: number) => isAwaited({ entry: leaves }, { viewUs: atUs, decidedUs: atUs });
    expect([1_900_000, 2_500_000, 3_000_000].map(isWaitedFor)).toEqual([false, true, false]);
    // The judge never gets to the later one past an LR2 negative-BPM reversal.
    expect(placesOf({ ...chart, reversalTimeUs: 2_500_000 })).toEqual([
      { at: '11@3400', taken: false, entry: { fromUs: -Infinity, blockUs: BLOCK_US, untilUs: BLOCK_US } },
      { at: '12@3400', taken: true, entry: { fromUs: -Infinity } },
    ]);
  });

  test('has a note a branch moved where it stood first, with the block it belongs to', () => {
    const conditionalBlocks = [
      { timeUs: BLOCK_US, defaultBranch: 1, branch: 0 },
      { timeUs: 3_000_000, defaultBranch: 1, branch: 0 },
    ];
    const moved = { block: 1, branch: 0, clock: true } as const;
    const arranged = [
      note('11', 1_000_000),
      note('11', 3_400_000),
      note('12', 3_400_000, { conditional: { block: 1, branch: 0 } }),
      note('13', 3_400_000, { conditional: { block: 0, branch: 1 } }),
    ];
    const chart = {
      conditionalBlocks,
      notes: [
        note('11', 1_000_000),
        note('11', 3_200_000, { conditional: moved, movedAtUs: 3_000_000 }),
        note('12', 3_200_000, { conditional: { block: 1, branch: 0 }, movedAtUs: 3_000_000 }),
        note('11', 3_400_000, { conditional: { ...moved, branch: 1 } }),
        note('13', 3_400_000, { conditional: { ...moved, branch: 1 } }),
      ],
    };
    const first = { fromUs: -Infinity, untilUs: 3_000_000 };
    const after = { fromUs: 3_000_000, awaitedFromUs: 3_000_000 };
    expect(placesOf(chart, arranged)).toEqual([
      { at: '11@1000', taken: true },
      { at: '11@3200', taken: true, entry: after },
      { at: '12@3200', taken: true, entry: { ...after, blockUs: 3_000_000 } },
      { at: '11@3400', taken: false, entry: first },
      { at: '12@3400', taken: false, entry: { fromUs: 3_000_000, blockUs: 3_000_000, untilUs: 3_000_000 } },
      // The block at 2 s took it away before the tempo changed.
      { at: '13@3400', taken: false, entry: { ...first, blockUs: BLOCK_US, untilUs: BLOCK_US } },
    ]);
  });
});

test('has a note once when the block of its first tag is not the one that decided it', () => {
  // Two blocks have it, and the play recorded it with the first, which left it out. The second did not take its branch.
  const conditionalBlocks = [
    { timeUs: 1_000_000, defaultBranch: 1, branch: 0 },
    { timeUs: BLOCK_US, defaultBranch: 1, branch: 1 },
  ];
  const arranged = [note('11', 2_100_000, { conditional: { block: 1, branch: 0 } })];
  const chart = { conditionalBlocks, notes: [note('11', 2_100_000, { conditional: { block: 0, branch: 2 } })] };
  expect(placesOf(chart, arranged)).toEqual([
    { at: '11@2100', taken: false, entry: { fromUs: 1_000_000, blockUs: 1_000_000, untilUs: 1_000_000 } },
  ]);
});

test.each([
  ['a note outside every branch', undefined],
  ['a note of the default, hit before the block', { block: 0, branch: 1 }],
])('has the first place of a note a branch moved from where %s stays', (_, conditional) => {
  const conditionalBlocks = [{ timeUs: BLOCK_US, defaultBranch: 1, branch: 0 }];
  const taken = { conditional: { block: 0, branch: 0 } };
  const arranged = [note('11', 2_100_000, conditional && { conditional }), note('11', 2_100_000, taken)];
  const chart = {
    conditionalBlocks,
    notes: [note('11', 2_050_000, { ...taken, movedAtUs: BLOCK_US }), note('11', 2_100_000)],
  };
  const entry = { fromUs: BLOCK_US, blockUs: BLOCK_US };
  expect(placesOf(chart, arranged)).toEqual([
    { at: '11@2050', taken: true, entry: { ...entry, awaitedFromUs: BLOCK_US } },
    { at: '11@2100', taken: true },
    { at: '11@2100', taken: false, entry: { ...entry, untilUs: BLOCK_US } },
  ]);
});

test('has a note at each place it had between two moves', () => {
  const conditionalBlocks = [BLOCK_US, 2_100_000, 2_200_000].map((timeUs) => ({ timeUs, defaultBranch: 1, branch: 0 }));
  const movedFrom = [
    { timeUs: 2_500_000, untilUs: BLOCK_US },
    { timeUs: 2_300_000, untilUs: 2_100_000 },
    { timeUs: 2_400_000, untilUs: 2_200_000 },
  ];
  const conditional = { block: 0, branch: 0, clock: true } as const;
  const notes = [note('11', 2_600_000, { conditional, movedAtUs: 2_200_000, movedFrom })];
  // The first place is that of the chart as the play laid it out.
  const [first, ...rest] = placesOf({ conditionalBlocks, notes }, [note('11', 2_500_000)]).slice(1);
  expect(first).toEqual({ at: '11@2500', taken: false, entry: { fromUs: -Infinity, untilUs: BLOCK_US } });
  expect(rest).toMatchObject([
    { at: '11@2300', taken: false, entry: { fromUs: BLOCK_US, untilUs: 2_100_000 } },
    { at: '11@2400', taken: false, entry: { fromUs: 2_100_000, untilUs: 2_200_000 } },
  ]);
});

test('has the note of the branch taken that one hit before the block replaced', () => {
  const taken = { conditional: { block: 0, branch: 0 } };
  const arranged = [note('11', 2_100_000, { conditional: { block: 0, branch: 1 } }), note('11', 2_100_000, taken)];
  const chart = {
    conditionalBlocks: [{ timeUs: BLOCK_US, defaultBranch: 1, branch: 0 }],
    notes: [note('11', 2_100_000)],
  };
  const entry = { fromUs: BLOCK_US, blockUs: BLOCK_US };
  expect(placesOf(chart, arranged)).toEqual([
    { at: '11@2100', taken: true },
    { at: '11@2100', taken: false, entry: { ...entry, untilUs: BLOCK_US } },
  ]);
  // The judge never gets to a block past an LR2 negative-BPM reversal.
  expect(placesOf({ ...chart, reversalTimeUs: 1_500_000 }, arranged)).toEqual([{ at: '11@2100', taken: true }]);
});

test('orders the notes of a lane by time, a long note before a tap at one instant', () => {
  const tap = { isLong: false, timeUs: 1_000 };
  const long = { isLong: true, timeUs: 1_000 };
  const later = { isLong: true, timeUs: 2_000 };
  expect([later, tap, long].sort(compareLaneNotes)).toEqual([long, tap, later]);
  expect(compareLaneNotes(tap, { ...tap })).toBe(0);
});

test('what a press sees of a note before and after its block', () => {
  const view = (viewUs: number) => ({ viewUs, decidedUs: viewUs });
  const see = (entry: Parameters<typeof isInView>[0]['entry'], viewUs: number) => ({
    inView: isInView({ entry }, viewUs),
    blockUs: blockAheadUs({ entry }, view(viewUs)),
    awaited: isAwaited({ entry }, view(viewUs)),
  });
  const branch = { fromUs: BLOCK_US, blockUs: BLOCK_US };
  expect(see(branch, 1_900_000)).toEqual({ inView: false, blockUs: BLOCK_US, awaited: true });
  expect(see(branch, BLOCK_US)).toEqual({ inView: true, blockUs: undefined, awaited: false });
  // A `#DEFAULT` note is on its lane until the block, which may take it away.
  const fallback = { fromUs: -Infinity, blockUs: BLOCK_US, untilUs: BLOCK_US };
  expect(see(fallback, 1_900_000)).toEqual({ inView: true, blockUs: BLOCK_US, awaited: false });
  expect(see(fallback, BLOCK_US)).toEqual({ inView: false, blockUs: undefined, awaited: false });
  // A press waits for a moved note at its first place only.
  const moved = { ...branch, awaitedFromUs: BLOCK_US };
  expect(see(moved, 1_900_000)).toEqual({ inView: false, blockUs: undefined, awaited: false });
  expect(see(undefined, 0)).toEqual({ inView: true, blockUs: undefined, awaited: false });
});
