import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { recordPlayFromSummary } from '../../records/best-record.ts';
import { parseReplay, serializeReplay, simulateReplay } from '../../replay/index.ts';
import { resolveRulesetResultLamp } from '../../replay/result-lamp.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type CharacterizationDriver, type ScriptStep } from './harness.ts';

/**
 * Full combos on charts with `#CONDITIONAL` blocks. The note count is the chart's with its `#DEFAULT` branches, so a
 * branch may play more or fewer notes than it: a full combo is every note played, GOOD or better, live and re-judged.
 */

/** Notes at 1 s and 2 s, a block at 3 s whose `#WHEN` branch always holds, and the lines of `after`. */
function chartWith(taken: readonly string[], defaults: readonly string[], after: readonly string[] = ['#00511:01']) {
  const source = [
    '#PLAYER 1',
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    '#WAV01 a.wav',
    '#00111:01',
    '#00211:01',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    ...taken,
    '#DEFAULT',
    ...defaults,
    '#ENDCONDITIONAL',
    ...after,
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

/** The branch taken has three notes more than the default's: seven notes on a chart that counts four. */
const LONGER = [['#00311:01010101'], ['#00311:01']] as const;
/** The branch taken has three notes fewer: four notes on a chart that counts seven. */
const SHORTER = [['#00311:01'], ['#00311:01010101']] as const;

type JudgeRuleset = 'lr2' | 'beatoraja' | 'plugout';

async function play(
  chartSource: ReturnType<typeof chartWith>,
  judgeRuleset: JudgeRuleset,
  script: readonly ScriptStep[],
  options: PlayerOptions = {},
  driver: CharacterizationDriver = 'manual',
) {
  const { chart, randomDraws, conditionalChart } = chartSource;
  const live: Array<boolean | undefined> = [];
  const observed = await observePlay({
    driver,
    chart,
    script: [...script].sort((left, right) => left.atMs - right.atMs),
    options: { judgeRuleset, randomDraws, conditionalChart, ...options },
    onFrame: (frame) => {
      const { fullCombo } = frame.summary;
      if (live.length === 0 || live.at(-1) !== fullCombo) live.push(fullCombo);
    },
  });
  const summary = observed.summary!;
  const native = observed.replay!.results!.native!;
  // The replay as a host stores it and reads it back.
  const rejudged = simulateReplay(parseReplay(serializeReplay(observed.replay!)), { ruleset: judgeRuleset });
  // Live play and re-judging agree on the verdict.
  expect(native.fullCombo).toBe(summary.fullCombo);
  expect(rejudged.fullCombo).toBe(summary.fullCombo);
  expect(rejudged.judge).toEqual(native.judge);
  expect(rejudged.noteCount).toBe(native.noteCount);
  const lamp = resolveRulesetResultLamp(native, judgeRuleset);
  expect(resolveRulesetResultLamp(rejudged, judgeRuleset)).toBe(lamp);
  expect(recordPlayFromSummary(summary, native.maxCombo, judgeRuleset).lamp).toBe(lamp);
  return { summary, lamp, live };
}

const taps = (...times: readonly number[]): ScriptStep[] => times.flatMap((atMs) => tap(atMs, '11'));

describe.each([
  ['lr2', 'FULL_COMBO'],
  ['beatoraja', 'MAX'],
] as const)('a full combo with #CONDITIONAL blocks under %s', (judgeRuleset, best) => {
  test('a longer branch with missed notes is none, though the hits reach the note count', async () => {
    const { summary, lamp, live } = await play(
      chartWith(...LONGER),
      judgeRuleset,
      taps(1000, 2000, 3000, 3250, 5000), // The notes at 3500 and 3750 ms are missed.
    );
    expect(summary).toMatchObject({ total: 4, perfect: 5, poor: 2, fullCombo: false });
    expect(lamp).toBe('NORMAL');
    expect(live).toEqual([false]);
  });

  test('a longer branch with a BAD is none', async () => {
    // Under both rulesets a press 130 ms late is a BAD.
    const { summary, lamp } = await play(
      chartWith(['#00311:0101'], ['#00311:01']),
      judgeRuleset,
      taps(1000, 2000, 3000, 3630, 5000),
    );
    expect(summary).toMatchObject({ total: 4, perfect: 4, bad: 1, fullCombo: false });
    expect(lamp).toBe('NORMAL');
  });

  test('a longer branch hit to its last note is one, from that note on', async () => {
    const { summary, lamp, live } = await play(
      chartWith(...LONGER),
      judgeRuleset,
      taps(1000, 2000, 3000, 3250, 3500, 3750, 5000),
    );
    expect(summary).toMatchObject({ total: 4, perfect: 7, poor: 0, fullCombo: true });
    expect(lamp).toBe(best);
    expect(live).toEqual([false, true]);
  });

  test('a shorter branch hit to its last note is one, below the note count', async () => {
    const { summary, lamp, live } = await play(chartWith(...SHORTER), judgeRuleset, taps(1000, 2000, 3000, 5000));
    expect(summary).toMatchObject({ total: 7, perfect: 4, poor: 0, fullCombo: true });
    expect(lamp).toBe(best);
    expect(live).toEqual([false, true]);
  });

  test('a shorter branch with a missed note is none', async () => {
    const { summary, lamp } = await play(chartWith(...SHORTER), judgeRuleset, taps(1000, 2000, 3000));
    expect(summary).toMatchObject({ total: 7, perfect: 3, poor: 1, fullCombo: false });
    expect(lamp).toBe('NORMAL');
  });

  test('a play given up with notes left is none, though the hits reach the note count', async () => {
    const { summary, lamp } = await play(chartWith(...LONGER), judgeRuleset, [
      ...taps(1000, 2000, 3000, 3250),
      command(3400, { kind: 'interrupt', reason: 'escape' }),
    ]);
    expect(summary).toMatchObject({ total: 4, perfect: 4, poor: 0, fullCombo: false });
    expect(lamp).not.toBe(best);
  });

  test('a play given up before a block that could bring in notes is none', async () => {
    // The default branch has no notes, so every note counted is hit before the block is evaluated at 3 s.
    const chart = chartWith(['#00311:0101'], [], []);
    const givenUp = await play(chart, judgeRuleset, [
      ...taps(1000, 2000),
      command(2300, { kind: 'interrupt', reason: 'escape' }),
    ]);
    expect(givenUp.summary).toMatchObject({ total: 2, perfect: 2, fullCombo: false });
    const missed = await play(chart, judgeRuleset, taps(1000, 2000));
    expect(missed.summary).toMatchObject({ total: 2, perfect: 2, poor: 2, fullCombo: false });
    const full = await play(chart, judgeRuleset, taps(1000, 2000, 3000, 3500));
    expect(full.summary).toMatchObject({ total: 2, perfect: 4, fullCombo: true });
    expect(full.lamp).toBe(best);
  });

  test('a branch without notes ends the notes where the block is evaluated', async () => {
    const { summary, lamp, live } = await play(chartWith([], ['#00311:0101'], []), judgeRuleset, taps(1000, 2000));
    expect(summary).toMatchObject({ total: 4, perfect: 2, fullCombo: true });
    expect(lamp).toBe(best);
    expect(live).toEqual([false, true]);
  });

  test('a charge note of the branch counts its head and its tail', async () => {
    const chart = chartWith(['#LNMODE 2', '#00351:0101'], ['#00311:01'], []);
    const held = await play(chart, judgeRuleset, [...taps(1000, 2000), ...tap(3000, '11', 500)]);
    expect(held.summary).toMatchObject({ bad: 0, poor: 0, fullCombo: true });
    const dropped = await play(chart, judgeRuleset, [
      ...taps(1000, 2000),
      { atMs: 3000, down: ['11'] },
      command(3200, { kind: 'interrupt', reason: 'escape' }),
    ]);
    expect(dropped.summary.fullCombo).toBe(false);
  });

  test('AUTO play is one, whichever branch it takes', async () => {
    for (const [taken, defaults] of [LONGER, SHORTER]) {
      const { lamp, live } = await play(chartWith(taken, defaults), judgeRuleset, [], { auto: true }, 'auto');
      expect(lamp).toBe(best);
      expect(live).toEqual([false, true]);
    }
  });
});

test('an empty POOR that breaks the combo costs the full combo of a branch, as on any chart', async () => {
  const options = { playVariant: '5' } as const;
  const hits = [1000, 2000, 3000, 5000];
  const broken = await play(chartWith(...SHORTER), 'beatoraja', taps(...hits, 4600), options);
  expect(broken.summary).toMatchObject({ perfect: 4, emptyPoor: 1, fullCombo: false });
  expect(broken.lamp).toBe('NORMAL');
  const before = await play(chartWith(...SHORTER), 'beatoraja', taps(...hits, 600), options);
  expect(before.summary).toMatchObject({ perfect: 4, emptyPoor: 1, fullCombo: true });
  expect(before.lamp).toBe('MAX');
});

test("plugout's AUTO SCRATCH notes, which it does not count, do not hold a full combo back", async () => {
  // The branch taken adds scratch notes only, still ahead when the play ends.
  const chart = chartWith(['#00316:0001'], [], []);
  const { summary } = await play(
    chart,
    'plugout',
    [...taps(1000, 2000), command(3200, { kind: 'interrupt', reason: 'escape' })],
    { autoScratch: true },
  );
  expect(summary).toMatchObject({ total: 2, perfect: 2, poor: 0, fullCombo: true });
});

test('a chart without the blocks carries no verdict of its own', async () => {
  const chart = resolvePlayChart(parseChart('#PLAYER 1\n#BPM 240\n#TOTAL 300\n#00111:01\n#00211:01', 'bms'), {
    conditionalBranches: true,
  });
  const { summary, lamp } = await play(chart, 'lr2', taps(1000, 2000));
  expect(summary).not.toHaveProperty('fullCombo');
  expect(lamp).toBe('FULL_COMBO');
});
