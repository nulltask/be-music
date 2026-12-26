import { describe, expect, test } from 'vite-plus/test';
import { playConditional, type ConditionalRuleset } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/*
 * `RATE` in a `#CONDITIONAL` condition is the score rate of the result, over the judgments the chart yields: a CN or HCN
 * makes two. At BPM 240 a measure lasts one second.
 */

/** Two long notes, a note and one behind the block, which `RATE>=threshold` decides on. */
const chartWith = (lnMode: number, threshold: number) => [
  '#RANK 3',
  '#LNTYPE 1',
  `#LNMODE ${lnMode}`,
  '#00151:0101',
  '#00252:0101',
  '#00313:01',
  '#CONDITIONAL 4',
  `#WHEN RATE>=${threshold}`,
  '#00414:01',
  '#DEFAULT',
  '#00415:01',
  '#ENDCONDITIONAL',
];

const SCRIPT = [...tap(1000, '11', 500), ...tap(2000, '12', 500), ...tap(3000, '13')];

describe.each(['lr2', 'beatoraja'] as const)('RATE under %s', (ruleset: ConditionalRuleset) => {
  test.each([
    // An LN makes one judgment: 3 of 4.
    ['an LN', 1, 75, 76],
    // A CN and an HCN make two: 5 of 6.
    ['a CN', 2, 83, 84],
    ['an HCN', 3, 83, 84],
  ])('counts the judgments of %s', async (_name, lnMode, reached, missed) => {
    for (const driver of ['manual', 'auto'] as const) {
      const branchAt = async (threshold: number) => {
        const { replay } = await playConditional({
          lines: chartWith(lnMode, threshold),
          script: driver === 'manual' ? SCRIPT : [],
          judgeRuleset: ruleset,
          driver,
        });
        return replay.chart.conditionalBlocks![0]!.branch;
      };
      expect([driver, await branchAt(reached), await branchAt(missed)]).toEqual([driver, 0, 1]);
    }
  });
});

test("RATE is over the 2P player's own judgments in a two-player play", async () => {
  // 1P has two notes and 2P a charge note, each with one more behind the block.
  const lines = (threshold: number) => [
    '#PLAYER 3',
    '#RANK 3',
    '#LNTYPE 1',
    '#LNMODE 2',
    '#00111:01',
    '#00161:0101',
    '#00211:01',
    '#CONDITIONAL 4',
    `#WHEN RATE>=${threshold}`,
    '#00412:01',
    '#00422:01',
    '#DEFAULT',
    '#00413:01',
    '#00423:01',
    '#ENDCONDITIONAL',
  ];
  const branchesAt = async (threshold: number) => {
    const { replay } = await playConditional({
      lines: lines(threshold),
      script: [...tap(1000, '11'), ...tap(1000, '21', 500)].sort((left, right) => left.atMs - right.atMs),
      judgeRuleset: 'lr2',
      options: { battleMode: 'TWO-PLAYER' },
    });
    const [block] = replay.chart.conditionalBlocks!;
    return [block!.branch, block!.secondPlayer?.branch];
  };
  // 1P: 1 of 3. 2P: 2 of 3.
  expect(await branchesAt(33)).toEqual([0, 0]);
  expect(await branchesAt(66)).toEqual([1, 0]);
  expect(await branchesAt(67)).toEqual([1, 1]);
});
