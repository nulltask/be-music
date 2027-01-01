import { describe, expect, test } from 'vite-plus/test';
import {
  at,
  playConditional,
  writeOutBranches,
  type ConditionalPlayRequest,
  type ConditionalRuleset,
} from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/*
 * Presses near objects that not only the block of their own branch decides: another block has an object at their place, or
 * pairs up the long notes of the lane another way. `playConditional` judges the replay again and fails when it scores
 * otherwise than the play.
 */

const HOLDS = 'COMBO>=0';
const FAILS = 'COMBO>=99';

/** A block that takes its `#WHEN` branch, or its `#DEFAULT` branch when `condition` fails. */
const block = (
  measure: number,
  when: readonly string[],
  fallback: readonly string[],
  condition: typeof HOLDS | typeof FAILS = HOLDS,
): readonly string[] => [
  `#CONDITIONAL ${measure}`,
  `#WHEN ${condition}`,
  ...when,
  '#DEFAULT',
  ...fallback,
  '#ENDCONDITIONAL',
];

type Request = Pick<ConditionalPlayRequest, 'lines' | 'script' | 'judgeRuleset' | 'options'>;

const play = ({ lines, ...request }: Request) => playConditional({ ...request, lines: ['#RANK 3', ...lines] });

/**
 * The score of `lines`, which has to be the one of the chart with branch `picks[n]` of block `n` written out. Its sounds
 * need not be the same: a press sounds the note it finds at once.
 */
async function scoreAsWritten(request: Request & { readonly picks: readonly number[] }) {
  const { lines, picks } = request;
  const { counts, summary } = await play(request);
  const written = await play({ ...request, lines: writeOutBranches(lines, picks) });
  expect(counts).toEqual(written.counts);
  expect(summary.maxCombo).toBe(written.summary.maxCombo);
  return counts;
}

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };

describe('a press waits for the block that', () => {
  interface Case {
    readonly name: string;
    readonly judgeRuleset: ConditionalRuleset;
    readonly lines: readonly string[];
    readonly picks: readonly number[];
    readonly script: ConditionalPlayRequest['script'];
    readonly counts: Partial<typeof NONE>;
  }
  const cases: readonly Case[] = [
    {
      name: 'has the same note as an earlier block, whose branch was not taken',
      judgeRuleset: 'beatoraja',
      lines: ['#LNTYPE 1', ...block(1, [], [at(2, '51', 0)]), ...block(2, [at(2, '51', 0)], []), '#00513:01'],
      picks: [0, 0],
      script: tap(1970, '11', 5),
      counts: { great: 1, poor: 1 },
    },
    {
      name: 'has the same mine as an earlier block, whose branch was not taken',
      judgeRuleset: 'lr2',
      lines: [...block(1, [at(2, '11', 950)], [at(2, 'D1', 500)]), ...block(2, [], [at(2, 'D1', 500)])],
      picks: [0, 0],
      script: tap(1985, '11', 400),
      counts: { poor: 1, emptyPoor: 1 },
    },
    {
      name: 'takes away the head of a long note that ends in a note of the branch taken',
      judgeRuleset: 'lr2',
      lines: ['#LNTYPE 1', ...block(1, [at(3, '51', 500)], []), ...block(2, [at(2, 'D1', 100)], [at(2, '51', 0)])],
      picks: [0, 0],
      script: tap(1960, '11', 100),
      counts: { poor: 1 },
    },
    {
      name: 'takes away the head of a long note that ends in a note of the branch taken, let go before it',
      judgeRuleset: 'lr2',
      lines: ['#LNTYPE 1', at(2, 'D1', 0), ...block(1, [at(2, '51', 100)], []), ...block(2, [], [at(2, '51', 0)])],
      picks: [0, 0],
      script: tap(1960, '11', 20),
      counts: { poor: 2 },
    },
  ];

  test.each(cases)('$name', async ({ counts, ...request }) => {
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, ...counts });
  });

  test('is still to come, but not for one an earlier block left out for good', async () => {
    // The tail of the long note of the default is the head of another without it.
    const pairs = [at(2, '51', 0), at(2, '51', 50)];
    const lines = ['#LNTYPE 1', at(2, '51', 0), ...block(1, [at(2, '51', 950)], [], FAILS), ...block(2, [], pairs)];
    const request = { lines, picks: [1, 0], script: tap(1850, '11', 400), judgeRuleset: 'lr2' } as const;
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, bad: 1 });
  });
});

describe('an ANY KEY press takes its lane once the block has picked', () => {
  const options = { anyKey: true } as const;

  test('and hits the note of another lane when the one of the default is gone', async () => {
    const lines = [...block(1, [at(2, '12', 0)], []), ...block(2, [at(2, 'D1', 0)], [at(2, '11', 0)])];
    const request = { lines, picks: [0, 0], script: tap(1900, '14', 20), judgeRuleset: 'lr2', options } as const;
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, good: 1 });
  });

  test.each([
    [
      'a mine it would hold down lies on the lane of the default',
      [at(2, 'D2', 0)],
      [at(2, '12', 0)],
      tap(1970, '13', 20),
    ],
    ['the default has a mine behind its note', [], [at(2, 'D1', 100), at(2, '11', 0)], tap(1970, '13', 300)],
  ])('and does nothing on its own lane when %s', async (_name, shared, fallback, script) => {
    const lines = [...shared, ...block(2, [], fallback)];
    expect(await scoreAsWritten({ lines, picks: [0], script, judgeRuleset: 'lr2', options })).toEqual(NONE);
  });

  test('and starts the long note of the branch taken', async () => {
    const other = block(1, [at(1, '51', 0)], [], FAILS);
    const lines = ['#LNTYPE 1', at(2, '51', 0), ...other, ...block(2, [at(2, '51', 500)], [])];
    const request = { lines, picks: [1, 0], script: tap(1970, '13', 300), judgeRuleset: 'lr2', options } as const;
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, bad: 1 });
  });

  test.each(['lr2', 'beatoraja'] as const)(
    'and finds its long note over by the next press under %s',
    async (judgeRuleset) => {
      // The first press is nearer to the note the block leaves out than to the long note, so both presses wait. The tail
      // passes between them, and the note of the second press is on the same lane.
      const long = [at(1, '51', 850), at(1, '51', 935)];
      const lines = ['#LNTYPE 1', ...long, at(2, '11', 20), ...block(2, [at(2, '12', 0)], [], FAILS)];
      const script = [...tap(1926, '14', 200), ...tap(1980, '13', 10)].sort((left, right) => left.atMs - right.atMs);
      const counts = await scoreAsWritten({ lines, picks: [1], script, judgeRuleset, options });
      expect(counts).toEqual({ ...NONE, good: 1, great: 1 });
    },
  );
});

describe('judging the replay again scores as the play did when', () => {
  test('a note that only came into play at the block lies ahead of a press that waited', async () => {
    // LR2 charges an empty POOR for the next note only, which is the one the press waited for.
    const lines = ['#LNTYPE 1', ...block(1, [at(1, '51', 100)], []), ...block(2, [], [at(2, '51', 500)])];
    const request = { lines, picks: [0, 0], script: tap(1985, '11', 400), judgeRuleset: 'lr2' } as const;
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, poor: 1 });
  });

  test('a press hit the head of a long note before the block that has a note behind it', async () => {
    const lines = [
      '#LNTYPE 1',
      ...block(1, [at(3, '51', 50), at(2, '51', 0)], []),
      ...block(2, [], [at(2, '11', 950)]),
    ];
    const script = [...tap(1900, '11', 20), ...tap(1985, '11', 400)];
    expect(await scoreAsWritten({ lines, picks: [0, 0], script, judgeRuleset: 'lr2' })).toEqual({ ...NONE, bad: 1 });
  });

  test.each([
    [
      'at the same place',
      [at(2, '51', 0, '02')],
      [at(2, '51', 0), at(3, '51', 0)],
      tap(1900, '11', 20),
      tap(1985, '11', 20),
    ],
    ['as its tail', [at(2, '51', 950)], [at(2, '51', 0)], tap(1850, '11', 20), tap(1900, '11', 300)],
  ])('a press hit a note of a later default, which an earlier one has %s', async (_name, first, second, ...taps) => {
    const lines = ['#LNTYPE 1', ...block(1, [], first), ...block(2, [], second)];
    expect((await play({ lines, script: taps.flat(), judgeRuleset: 'lr2' })).counts).toEqual({ ...NONE, bad: 1 });
  });

  // Objects written before their own block still pair up the long notes behind it.
  test.each([
    ['ends in', 'lr2', at(1, '51', 50), tap(1960, '11', 20), { great: 1, poor: 1 }],
    ['begins at', 'beatoraja', at(1, '51', 0), tap(1850, '11', 100), { bad: 1, poor: 1 }],
  ] as const)(
    'the default of a later block %s a note of the branch taken: %s',
    async (_name, judgeRuleset, early, script, counts) => {
      const lines = ['#LNTYPE 1', ...block(1, [at(2, '51', 0)], []), ...block(2, [], [early])];
      expect((await play({ lines, script, judgeRuleset })).counts).toEqual({ ...NONE, ...counts });
    },
  );

  test('a branch pairs up the long notes behind it by an object before its block', async () => {
    const [first, second] = [block(1, [at(2, '51', 0)], []), block(3, [at(2, '51', 0)], [])];
    const lines = ['#LNTYPE 1', at(3, '51', 50), ...first, ...second];
    const request = { lines, picks: [0, 0], script: tap(2990, '11', 300), judgeRuleset: 'beatoraja' } as const;
    expect(await scoreAsWritten(request)).toEqual({ ...NONE, good: 1, poor: 1 });
  });

  test.each([
    ['a note', [at(2, '11', 100)], [at(1, '11', 100)], [at(2, 'D1', 0)], tap(1900, '11', 350), { poor: 2 }],
    ['a note of its default', [], [at(2, 'D1', 0)], [at(2, '11', 50)], tap(1960, '11', 20), { good: 1 }],
  ])(
    'a press did not wait for %s near a mine of a block behind it',
    async (_name, shared, when, fallback, script, counts) => {
      const lines = [...shared, ...block(2, [], [], FAILS), ...block(3, when, fallback)];
      expect((await play({ lines, script, judgeRuleset: 'lr2' })).counts).toEqual({ ...NONE, ...counts });
    },
  );
});
