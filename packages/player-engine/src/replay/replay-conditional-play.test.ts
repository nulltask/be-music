import { describe, expect, test } from 'vite-plus/test';
import { advanceConditionalPlay, startConditionalPlay } from '../core/conditional-play.ts';
import type { ReplayConditionalBlock } from './conditional-blocks.ts';
import type { ReplayChart, ReplayNote } from './format.ts';
import { createReplayConditionalPlay } from './replay-conditional-play.ts';

const BLOCKS: ReplayConditionalBlock[] = [
  { timeUs: 1_000_000, defaultBranch: 1, branch: 0 },
  { timeUs: 2_000_000, defaultBranch: 1, branch: 1, earlierTimes: [{ timeUs: 3_000_000, until: 0 }] },
];

function createChart(added: ReplayNote[], more: Partial<ReplayChart> = {}): ReplayChart {
  return {
    notes: [],
    arrangedNotes: { removed: [], added, changesRecorded: true },
    lnMode: 1,
    ...more,
  } as unknown as ReplayChart;
}

/** Plays the blocks up to `seconds` and tells the notes in play then. */
function playTo(
  chart: ReplayChart,
  seconds: number,
  {
    blocks = BLOCKS,
    player,
    judged = [],
  }: { blocks?: ReplayConditionalBlock[]; player?: 1 | 2; judged?: number[] } = {},
) {
  const play = createReplayConditionalPlay(chart, blocks, player);
  const { conditional, notes, readReversalSeconds } = play;
  const lists = { ...notes, invisibleNotes: [] };
  startConditionalPlay(conditional, lists);
  for (const at of judged) notes.scorableNotes[at]!.judged = true;
  conditional.clock?.reach(seconds);
  const cursor = advanceConditionalPlay(conditional, lists, 0, seconds, readReversalSeconds, () => {
    throw new Error('no condition is evaluated');
  });
  const inPlay = [...notes.scorableNotes, ...notes.landmineNotes]
    .filter(({ conditionalHidden }) => conditionalHidden !== true)
    .map((note) => ('endSeconds' in note && note.endSeconds ? [note.seconds, note.endSeconds] : note.seconds));
  return { ...play, cursor, inPlay };
}

const tap = (timeUs: number, more: Partial<ReplayNote> = {}): ReplayNote => ({
  channel: '11',
  type: 'normal',
  timeUs,
  ...more,
});

describe('the blocks of a replay', () => {
  test('are due where the play had them at each choice, and take their recorded branches', () => {
    expect(playTo(createChart([]), 0.5).conditional.blocks.map(({ seconds }) => seconds)).toEqual([1, 3]);
    const { conditional, cursor } = playTo(createChart([]), 1.5);
    expect(cursor).toBe(1);
    expect(conditional.blocks.map(({ seconds }) => seconds)).toEqual([1, 2]);
    expect(conditional.run.selections).toEqual([0, undefined]);
    expect(playTo(createChart([]), 2).conditional.run.selections).toEqual([0, 1]);
  });

  test('close with the one they are nested in, by the branch the replay has', () => {
    const blocks = [BLOCKS[0]!, { timeUs: 1_000_000, defaultBranch: 1, branch: 2, parent: { block: 0, branch: 1 } }];
    expect(playTo(createChart([]), 1, { blocks }).conditional.run.selections).toEqual([0, 2]);
  });

  test('move the reversal of the chart, which they can also bring in or take away', () => {
    const reversals = (previousReversal: { timeUs?: number }, reversalTimeUs?: number) => {
      const blocks = [{ ...BLOCKS[0]!, previousReversal }];
      return [0.5, 1].map((at) => playTo(createChart([], { reversalTimeUs }), at, { blocks }).readReversalSeconds());
    };
    expect(reversals({ timeUs: 5_000_000 }, 4_000_000)).toEqual([5, 4]);
    expect(reversals({}, 4_000_000)).toEqual([undefined, 4]);
    expect(reversals({ timeUs: 5_000_000 })).toEqual([5, undefined]);
  });
});

describe('the notes of a replay', () => {
  test('are switched by their tags, and changed as the replay tells', () => {
    const chart = createChart([
      tap(1_500_000, { conditional: { block: 0, branch: 1 } }),
      tap(1_600_000, { conditional: { block: 0, branch: 0 } }),
      tap(4_000_000, {
        changes: [
          { block: 0, timeUs: 3_500_000 },
          { block: 1, inPlay: false },
        ],
      }),
      tap(5_000_000, {
        type: 'long',
        endTimeUs: 6_000_000,
        changes: [{ block: 0, timeUs: 4_500_000, endTimeUs: 5_500_000 }],
      }),
    ]);
    expect(playTo(chart, 0.5).inPlay).toEqual([1.5, 4, [5, 6]]);
    expect(playTo(chart, 1).inPlay).toEqual([1.6, 3.5, [4.5, 5.5]]);
    expect(playTo(chart, 2).inPlay).toEqual([1.6, [4.5, 5.5]]);
  });

  test('stay where they were judged ahead of a block', () => {
    const long: Partial<ReplayNote> = { type: 'long', endTimeUs: 2_000_000 };
    const chart = createChart([
      tap(1_100_000, { ...long, changes: [{ block: 0, timeUs: 1_050_000, endTimeUs: 1_800_000 }] }),
      tap(1_200_000, { channel: '12', changes: [{ block: 0, inPlay: false }] }),
    ]);
    // The tail is not judged yet, and follows the clock.
    expect(playTo(chart, 1, { judged: [0, 1] }).inPlay).toEqual([[1.1, 1.8], 1.2]);
  });

  test('bring in none where the note judged by now was to leave', () => {
    const chart = createChart([
      tap(1_200_000, { changes: [{ block: 0, inPlay: false }] }),
      tap(1_200_000, { conditional: { block: 1, branch: 0 }, changes: [{ block: 0, inPlay: true }] }),
    ]);
    expect(playTo(chart, 1).notes.scorableNotes.map((note) => note.conditionalHidden === true)).toEqual([true, false]);
    const { notes } = playTo(chart, 1, { judged: [0] });
    expect(notes.scorableNotes.map((note) => note.conditionalHidden === true)).toEqual([false, true]);
  });

  test('of an older replay are those the play left, by their tags', () => {
    const notes = [
      tap(1_500_000, { conditional: { block: 0, branch: 1 } }),
      tap(1_600_000, { conditional: { block: 0, branch: 0 }, movedAtUs: 1_000_000 }),
    ];
    const older = createChart([tap(9_000_000)], { notes, arrangedNotes: { removed: [], added: [tap(9_000_000)] } });
    expect(playTo(older, 0.5).inPlay).toEqual([1.5]);
    expect(playTo(older, 1).inPlay).toEqual([1.6]);
  });
});

describe('the 2P player of a replay', () => {
  const blocks: ReplayConditionalBlock[] = [
    { timeUs: 1_000_000, defaultBranch: 1, branch: 0, secondPlayer: { branch: 1, timeUs: 1_000_000 } },
  ];

  test('takes branches of their own on the clock of the 1P player', () => {
    const chart = createChart([
      tap(1_500_000, { channel: '21', conditional: { block: 0, branch: 1 } }),
      tap(4_000_000, { channel: '21', changes: [{ block: 0, clock: true, timeUs: 3_000_000 }] }),
    ]);
    const { conditional, inPlay } = playTo(chart, 1, { blocks, player: 2 });
    expect(conditional.run.selections).toEqual([1]);
    expect(conditional.clock!.play.run.selections).toEqual([0]);
    expect(inPlay).toEqual([1.5, 3]);
  });

  test('has the notes of an older replay that the clock moved, and none it took away', () => {
    const notes = [
      tap(1_500_000, { channel: '21', conditional: { block: 0, branch: 0, clock: true } }),
      tap(1_600_000, { channel: '21', conditional: { block: 0, branch: 1, clock: true } }),
    ];
    const older = createChart([], { notes, arrangedNotes: undefined });
    expect(playTo(older, 1, { blocks, player: 2 }).inPlay).toEqual([1.5]);
  });
});
