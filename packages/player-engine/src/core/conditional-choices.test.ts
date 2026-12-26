import { describe, expect, test } from 'vite-plus/test';
import { playConditional, writeOutBranches, type ConditionalPlayRequest } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/*
 * Which branch a `#CONDITIONAL` block takes, and when: at BPM 240 a measure lasts one second. A block is evaluated when
 * the play reaches it, wherever the file has it, and takes no branch when no condition holds and it has no `#DEFAULT`, as
 * an `#IF` that does not hold plays nothing.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };

/** Plays `lines` and the chart with branch `picks[n]` of the block written as number `n`, and compares the judgments. */
async function playAsWritten(request: ConditionalPlayRequest & { readonly picks: readonly number[] }) {
  const lines = ['#RANK 3', ...request.lines];
  const play = await playConditional({ ...request, lines });
  const written = await playConditional({ ...request, lines: writeOutBranches(lines, request.picks) });
  expect(play.counts).toEqual(written.counts);
  expect(play.summary.maxCombo).toBe(written.summary.maxCombo);
  return play;
}

describe.each(RULESETS)('blocks written out of order under %s', (judgeRuleset) => {
  const block = (measure: number, when: string, fallback: string, condition = 'COMBO>=1') => [
    `#CONDITIONAL ${measure}`,
    `#WHEN ${condition}`,
    when,
    '#DEFAULT',
    fallback,
    '#ENDCONDITIONAL',
  ];

  test('are evaluated in the order the play reaches them', async () => {
    const lines = [
      ...block(4, '#00411:02', '#00412:02', 'COMBO>=2'),
      ...block(2, '#00213:02', '#00214:02'),
      '#00111:01',
      '#00511:01',
    ];
    const script = [...tap(1000, '11'), ...tap(2000, '13'), ...tap(4000, '11'), ...tap(5000, '11')];
    const { counts, replay } = await playAsWritten({ lines, script, judgeRuleset, picks: [0, 0] });
    expect(counts).toEqual({ ...NONE, pgreat: 4 });
    expect(replay.chart.conditionalBlocks).toMatchObject([
      { timeUs: 2_000_000, branch: 0 },
      { timeUs: 4_000_000, branch: 0 },
    ]);
  });

  test('change the tempo in the order the play reaches them', async () => {
    // From measure 2 on a measure lasts two seconds, and from measure 3 on half a second.
    const lines = [
      '#BPM01 120',
      '#BPM02 480',
      ...block(3, '#00308:02', '#00413:01'),
      ...block(2, '#00208:01', '#00213:01'),
      '#00111:01',
      '#00411:01',
      '#00511:01',
    ];
    const script = [...tap(1000, '11'), ...tap(4500, '11'), ...tap(5000, '11')];
    const { counts } = await playAsWritten({ lines, script, judgeRuleset, picks: [0, 0] });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
  });
});

describe.each(RULESETS)('a block without #DEFAULT under %s', (judgeRuleset) => {
  const lines = (first: string, second: string) => [
    '#00111:01',
    '#CONDITIONAL 2',
    `#WHEN ${first}`,
    '#00211:02',
    `#WHEN ${second}`,
    '#00212:02',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  const around = [...tap(1000, '11'), ...tap(5000, '11')];

  test('takes no branch when no condition holds', async () => {
    const request = { lines: lines('COMBO>=99', 'MISS>=99'), judgeRuleset, picks: [2] };
    const { counts, summary, replay } = await playAsWritten({ ...request, script: around });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    // The chart is counted without the branches, and the play has all of its notes.
    expect(summary.total).toBe(2);
    expect(replay.chart.conditionalBlocks).toMatchObject([{ defaultBranch: 2 }]);
    const auto = await playAsWritten({ ...request, script: [], driver: 'auto' });
    expect(auto.counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test.each([
    ['first', 'COMBO>=1', 'COMBO>=1', 0, '11'],
    ['second', 'COMBO>=99', 'COMBO>=1', 1, '12'],
  ] as const)('takes the %s branch once its condition holds', async (_name, first, second, pick, lane) => {
    const script = [...around, ...tap(2000, lane)].sort((left, right) => left.atMs - right.atMs);
    const { counts, summary } = await playAsWritten({
      lines: lines(first, second),
      script,
      judgeRuleset,
      picks: [pick],
    });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
    expect(summary.total).toBe(2);
  });

  test('keeps the tempo, and leaves that of the next block alone', async () => {
    const chart = [
      '#BPM01 120',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=99',
      '#00208:01',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 3',
      '#WHEN COMBO>=1',
      '#00308:01',
      '#ENDCONDITIONAL',
      '#00111:01',
      '#00411:01',
    ];
    const script = [...tap(1000, '11'), ...tap(5000, '11')];
    const { counts } = await playAsWritten({ lines: chart, script, judgeRuleset, picks: [1, 0] });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('has the notes of a nested block only in the branch taken', async () => {
    const chart = (outer: string) => [
      '#00111:01',
      '#CONDITIONAL 2',
      `#WHEN ${outer}`,
      '#00211:02',
      '#CONDITIONAL 3',
      '#WHEN COMBO>=1',
      '#00311:02',
      '#ENDCONDITIONAL',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    const request = { judgeRuleset };
    const none = await playConditional({ ...request, lines: ['#RANK 3', ...chart('COMBO>=99')], script: around });
    expect(none.counts).toEqual({ ...NONE, pgreat: 2 });
    const script = [...tap(1000, '11'), ...tap(2000, '11'), ...tap(3000, '11'), ...tap(5000, '11')];
    const both = await playConditional({ ...request, lines: ['#RANK 3', ...chart('COMBO>=1')], script });
    expect(both.counts).toEqual({ ...NONE, pgreat: 4 });
  });
});
