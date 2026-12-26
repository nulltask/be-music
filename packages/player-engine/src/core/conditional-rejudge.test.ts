import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import { simulateReplay } from '../replay/index.ts';
import {
  playConditional,
  type ConditionalPlayRequest,
  type ConditionalRuleset,
} from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

/**
 * Presses near a `#CONDITIONAL` block, whose notes the replay records as the branches taken left them.
 * `playConditional` judges the replay again and fails when it gives other counts or another gauge than the play.
 */

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
const RULESETS: readonly ConditionalRuleset[] = ['lr2', 'beatoraja'];

function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: ConditionalRuleset,
  options?: ConditionalPlayRequest['options'],
) {
  return playConditional({ lines, script, judgeRuleset, ...(options !== undefined ? { options } : {}) });
}

describe('a play that ends on failure before a block', () => {
  // Sixteen notes nobody hits empty the gauge between 2 s and 3 s, where the block is.
  const lines = [
    '#TOTAL 300',
    '#00211:' + '01'.repeat(16),
    '#CONDITIONAL 3',
    '#WHEN POOR>=1',
    '#00312:01010101',
    '#DEFAULT',
    '#00313:01',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  const options = { gauge: 'HARD', endOnFailure: true } as const;

  test('charges the empty POOR of a press near a note of the block', async () => {
    expect((await play(lines, tap(2100, '13', 40), 'lr2', options)).counts.emptyPoor).toBe(1);
  });

  test('charges every one of them before the gauge empties', async () => {
    const presses = [...tap(2600, '13', 20), ...tap(2640, '13', 20), ...tap(2680, '13', 20)];
    expect((await play(lines, presses, 'beatoraja', options)).counts.emptyPoor).toBe(2);
  });

  test('counts a press that waited for the block when the gauge emptied', async () => {
    // 60 ms early for the first note of the branch, which only the block brings in.
    const branch = ['#CONDITIONAL 3', '#WHEN POOR>=1', '#00312:01', '#DEFAULT', '#00313:01', '#ENDCONDITIONAL'];
    const chart = ['#TOTAL 300', '#RANK 3', '#00211:' + '01'.repeat(16), ...branch, '#00511:01'];
    for (const ruleset of RULESETS) await play(chart, tap(2940, '12', 20), ruleset, options);
  });
});

test.each(['TWO-PLAYER', 'OFF'] as const)(
  'a play that ended on failure takes no block it never reached: %s',
  async (battleMode) => {
    // The gauge empties before the block at measure 3; a seek past it rebuilds the play to its end.
    const lines = [
      '#TOTAL 300',
      '#00111:' + '01'.repeat(16),
      '#CONDITIONAL 3',
      '#WHEN POOR>=1',
      '#00312:01010101',
      '#DEFAULT',
      '#00313:01',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    const options = { gauge: 'HARD', endOnFailure: true, battleMode, judgeRuleset: 'lr2' } as const;
    const source = parseBMS(['#BPM 240', '#WAV01 a.wav', ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const played = await observePlay({
      driver: 'manual',
      chart,
      options: { ...options, conditionalChart },
      script: [],
    });
    const { inputs, chart: recorded } = played.replay!;
    expect(recorded.conditionalBlocks![0]!.branch).toBeUndefined();
    const view = {
      ...options,
      conditionalChart,
      replayInputs: inputs,
      conditionalSelections: [undefined],
      conditionalSelections2P: [undefined],
    };
    for (const script of [[], [command(500, { kind: 'seek', seconds: 4.5 })]]) {
      const { summary } = await observePlay({ driver: 'manual', chart, options: view, script });
      expect(summary).toEqual(played.summary);
    }
  },
);

test('a press on a shared tap goes to it, not to a long note of the branch at the same instant', async () => {
  const lines = [
    '#LNTYPE 1',
    '#00111:01',
    '#00311:01',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=1',
    '#00351:0101',
    '#DEFAULT',
    '#00312:01',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  for (const ruleset of RULESETS) {
    const { counts } = await play(lines, [...tap(1000, '11', 20), ...tap(2985, '11', 20)], ruleset);
    expect(counts.pgreat).toBe(2);
  }
});

test('an empty POOR breaks the combo where the press was', async () => {
  const lines = [
    '#TOTAL 500',
    '#RANK 3',
    '#00111:0000000000000001',
    '#CONDITIONAL 2',
    '#WHEN MISS==0',
    '#00213:00010000',
    '#DEFAULT',
    '#00215:00000001',
    '#ENDCONDITIONAL',
    '#00311:01010101',
    '#00411:01010101',
  ];
  const script = [...tap(1800, '13', 20), ...tap(1875, '11', 20), ...tap(2250, '13', 20)];
  for (let atMs = 3000; atMs <= 4750; atMs += 250) script.push(...tap(atMs, '11', 20));
  for (const ruleset of RULESETS) {
    const { counts, replay, summary } = await play(lines, script, ruleset);
    expect(counts).toMatchObject({ pgreat: 10, poor: 0 });
    const again = simulateReplay(replay, { ruleset });
    expect({ maxCombo: again.maxCombo, fullCombo: again.fullCombo }).toEqual({
      maxCombo: replay.results!.native!.maxCombo,
      fullCombo: summary.fullCombo,
    });
  }
});

describe('a block at a rounded position', () => {
  // `2.666667` is past two thirds of measure 2, by more than a microsecond where a measure is long.
  test.each([60, 90, 120, 240, 300])('switches the notes at the position it means at BPM %i', async (bpm) => {
    const lines = [
      `#BPM ${bpm}`,
      '#00111:01',
      '#CONDITIONAL 2.666667',
      '#WHEN MISS>0',
      '#00213:000001',
      '#DEFAULT',
      '#00211:000001',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    const at = (measure: number) => (measure * 240_000) / bpm;
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, [...tap(at(2 + 2 / 3), '13'), ...tap(at(5), '11')], ruleset);
      expect(counts).toEqual({ ...NONE, pgreat: 2, poor: 1 });
    }
  });

  test('takes the tempo a branch sets at the position it means', async () => {
    const lines = [
      '#BPM01 480',
      '#00111:01',
      '#CONDITIONAL 2.666667',
      '#WHEN MISS>0',
      '#00208:000001',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, tap(2666.667 + (7 / 3) * 500, '11'), ruleset);
      expect(counts).toEqual({ ...NONE, pgreat: 1, poor: 1 });
    }
  });
});

test('an empty POOR is charged near a note that leaves with the block its own is nested in', async () => {
  const lines = [
    '#CONDITIONAL 2.75',
    '#WHEN MAXCOMBO<4',
    '#DEFAULT',
    '#CONDITIONAL 3.25',
    '#DEFAULT',
    '#00316:01000000',
    '#ENDCONDITIONAL',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  expect((await play(lines, tap(2254, '16', 20), 'lr2')).counts.emptyPoor).toBe(1);
  expect((await play(lines, tap(2700, '16', 20), 'beatoraja')).counts.emptyPoor).toBe(1);
});

test('a press takes the note it saw, not one the tempo of the branch brings nearer', async () => {
  const lines = [
    '#RANK 3',
    '#BPM01 720',
    '#00212:000101' + '00'.repeat(13),
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    '#00208:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 6',
    '#WHEN COMBO>=99',
    '#00608:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00714:01',
  ];
  for (const ruleset of RULESETS) await play(lines, [...tap(1995, '12', 20), ...tap(2041, '12', 20)], ruleset);
});
