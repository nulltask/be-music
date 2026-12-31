import { describe, expect, test } from 'vite-plus/test';
import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { verifyReplayChart } from '../../replay/chart-verification.ts';
import { parseReplay, serializeReplay, simulateReplay, type ReplayInputEvent } from '../../replay/index.ts';
import { runRecordedPlay } from '../../test-support/recorded-play.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay } from './harness.ts';

/** Plays at BPM 240, a measure a second, without a press, so that `#WHEN MISS>=1` holds after measure 1. */
async function playMissing(lines: readonly string[]) {
  const source = parseBMS(
    ['#BPM 240', '#WAV01 a.wav', '#BPM01 -120', '#00111:01010101', '#00911:01', ...lines].join('\n'),
  );
  const { chart, conditionalChart, randomDraws } = resolvePlayChart(source, {
    conditionalBranches: true,
    random: () => 0,
  });
  const { replay } = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart, randomDraws, judgeRuleset: 'lr2' },
    // A reversed play goes on until it is left.
    script: [command(12_000, { kind: 'interrupt', reason: 'escape' })],
  });
  return {
    replay: parseReplay(serializeReplay(replay!)),
    document: JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined }))),
  };
}

const REVERSING = ['#CONDITIONAL 2', '#WHEN MISS>=1', '#00308:01', '#DEFAULT', '#ENDCONDITIONAL'];

describe('a #CONDITIONAL branch with a negative BPM', () => {
  test.each([
    [
      'closed with the default branch it is in',
      ['#DEFAULT', '#CONDITIONAL 5', '#WHEN MISS>=1', '#00511:01', '#DEFAULT', '#00512:01', '#ENDCONDITIONAL'],
      [0, 2],
    ],
    [
      'never reached in the branch taken',
      ['#CONDITIONAL 5', '#WHEN MISS>=1', '#00511:01', '#DEFAULT', '#00512:01', '#ENDCONDITIONAL', '#DEFAULT'],
      [0, undefined],
    ],
  ])('binds the reversal to the branches taken around a nested block %s', async (_name, nested, branches) => {
    const { replay, document } = await playMissing([
      '#CONDITIONAL 2',
      '#WHEN MISS>=1',
      '#00308:01',
      ...nested,
      '#ENDCONDITIONAL',
    ]);
    expect(replay.chart.conditionalBlocks?.map((block) => block.branch)).toEqual(branches);
    expect(replay.chart.reversalTimeUs).toBe(3_000_000);
    expect(replay.chart.reversalActivationUs).toBeGreaterThanOrEqual(3_000_000);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
    const forged = structuredClone(replay);
    forged.chart.reversalTimeUs = 2_500_000;
    expect(verifyReplayChart(forged, document)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
  });

  test('reverses at an undefined #BPMxx in the branch taken, as at a negative one', async () => {
    const { replay, document } = await playMissing(REVERSING.map((line) => line.replace('#00308:01', '#00308:02')));
    expect(replay.chart.conditionalBlocks?.map((block) => block.branch)).toEqual([0]);
    expect(replay.chart.reversalTimeUs).toBe(3_000_000);
    expect(replay.chart.reversalActivationUs).toBeGreaterThanOrEqual(3_000_000);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
  });

  test.each([
    ['brings one', REVERSING, {}, { timeUs: 2_500_000 }, 'conditional'],
    [
      'takes one away',
      ['#CONDITIONAL 2', '#WHEN MISS>=1', '#DEFAULT', '#00308:01', '#ENDCONDITIONAL'],
      { timeUs: 3_000_000 },
      {},
      'timing',
    ],
    [
      'moves one by its tempo',
      ['#00508:01', '#BPM02 120', '#CONDITIONAL 2', '#WHEN MISS>=1', '#00308:02', '#DEFAULT', '#ENDCONDITIONAL'],
      { timeUs: 5_000_000 },
      { timeUs: 7_000_000 },
      'timing',
    ],
  ])('binds the reversal before a block that %s', async (_name, lines, previousReversal, forged, reason) => {
    const { replay, document } = await playMissing(lines);
    const block = replay.chart.conditionalBlocks![0]!;
    expect(block.previousReversal).toEqual(previousReversal);
    // A document whose `#DEFAULT` branches reverse has no timing to check the notes by.
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason });
    block.previousReversal = forged;
    expect(verifyReplayChart(replay, document)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
  });

  test('leaves the reversal unchecked where a nested block the play never reached decides its time', async () => {
    const { replay, document } = await playMissing([
      '#CONDITIONAL 2',
      '#WHEN MISS>=1',
      '#CONDITIONAL 4',
      '#WHEN MISS>=1',
      '#00403:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00608:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ]);
    expect(replay.chart.conditionalBlocks?.map((block) => block.branch)).toEqual([0, 0]);
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'conditional' });
    delete replay.chart.conditionalBlocks![1]!.branch;
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'timing' });
  });

  test.each([
    ['a chart with #RANDOM', ['#RANDOM 2', '#IF 1', '#00211:01', '#ENDIF', '#ENDRANDOM', ...REVERSING]],
    [
      'a chart with more paths than a document lists',
      [
        ...REVERSING,
        ...[4, 5, 6, 7, 8, 9, 10, 11].flatMap((measure) => [
          `#CONDITIONAL ${measure}`,
          '#WHEN MISS>=1',
          '#DEFAULT',
          '#ENDCONDITIONAL',
        ]),
      ],
    ],
  ])('leaves the reversal of %s unchecked, and nothing else', async (_name, lines) => {
    const { replay, document } = await playMissing(lines);
    expect(document.conditionalReversals).toBeUndefined();
    expect(replay.chart.reversalActivationUs).toBeDefined();
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'unchecked', reason: 'timing' });

    const moved = structuredClone(replay);
    moved.chart.notes[0]!.timeUs += 50_000;
    expect(verifyReplayChart(moved, document)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    // The document holds every default branch, so a play that stayed on them met no reversal.
    const forged = structuredClone(replay);
    for (const block of forged.chart.conditionalBlocks!) block.branch = block.defaultBranch;
    expect(verifyReplayChart(forged, document)).toMatchObject({ status: 'mismatch', reason: 'reversal' });
  });
});

test('a replay without the activation judges past the reversal on the mirrored clock', async () => {
  // The note is where the chart reverses, so a press 0.6 s later is 0.6 s ahead of it on the mirrored clock.
  const lines = [
    '#BPM 240',
    '#BPM01 -120',
    '#00311:0001',
    '#00308:0001',
    '#CONDITIONAL 9',
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS(lines.join('\n')), { conditionalBranches: true });
  const press: ReplayInputEvent = { timeUs: 4_100_000, action: 'down', channels: ['11'], source: 0 };
  const { summary, replay } = await runRecordedPlay(chart, [press], 'lr2', { conditionalChart });
  expect(replay.chart.reversalTimeUs).toBe(3_500_000);
  expect(replay.chart.reversalActivationUs).toBeUndefined();
  expect(summary.emptyPoor).toBe(1);
  expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toEqual(replay.results!.native!.judge);
});

test('a #DEFAULT branch keeps the length of a measure that has begun, as the fingerprint reads it', async () => {
  const { replay, document } = await playMissing([
    '#CONDITIONAL 3.5',
    '#WHEN COMBO>=99',
    '#DEFAULT',
    '#00102:0.5',
    '#00302:0.5',
    '#00402:0.5',
    '#ENDCONDITIONAL',
  ]);
  // Only measure 4 is half as long: the last note, in measure 9, is half a second early.
  expect(replay.chart.notes.map((note) => note.timeUs / 1_000_000)).toEqual([1, 1.25, 1.5, 1.75, 8.5]);
  expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
});

describe('a reversed play ends at the reversal when no note is left ahead', () => {
  const play = async (lines: readonly string[], battleMode: 'OFF' | 'TWO-PLAYER' = 'OFF') => {
    const source = parseBMS(['#BPM 240', '#WAV01 a.wav', '#BPM01 -120', '#00111:01', ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const { replay } = await observePlay({
      driver: 'manual',
      chart,
      options: { judgeRuleset: 'lr2', battleMode, ...(conditionalChart ? { conditionalChart } : {}) },
      script: [command(12_000, { kind: 'interrupt', reason: 'escape' })],
    });
    return replay!.play.end.reason === 'complete-at-reversal';
  };
  const FAR = '#00911:01';
  const block = (condition: string, when: readonly string[], fallback: readonly string[]) => [
    '#CONDITIONAL 2',
    `#WHEN ${condition}`,
    ...when,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
  ];

  test.each(['OFF', 'TWO-PLAYER'] as const)('whatever a branch not taken holds (%s)', async (battleMode) => {
    const reversal = '#00408:01';
    expect(await play([reversal], battleMode)).toBe(true);
    expect(await play([reversal, FAR], battleMode)).toBe(false);
    expect(await play([reversal, ...block('COMBO>=99', [FAR], [])], battleMode)).toBe(true);
    expect(await play([reversal, ...block('COMBO>=0', [FAR], [])], battleMode)).toBe(false);
    expect(await play(block('COMBO>=0', [reversal], [FAR]), battleMode)).toBe(true);
    expect(await play(block('COMBO>=0', [reversal, FAR], []), battleMode)).toBe(false);
  });

  test.each(['OFF', 'TWO-PLAYER'] as const)('whatever a branch not taken sounds (%s)', async (battleMode) => {
    const reversal = '#00408:01';
    const sound = '#00901:01';
    expect(await play([reversal, sound], battleMode)).toBe(false);
    expect(await play([reversal, ...block('COMBO>=99', [sound], [])], battleMode)).toBe(true);
    expect(await play([reversal, ...block('COMBO>=0', [sound], [])], battleMode)).toBe(false);
    expect(await play([reversal, ...block('COMBO>=0', [], [sound])], battleMode)).toBe(true);
    expect(await play(block('COMBO>=0', [reversal], [sound]), battleMode)).toBe(true);
  });
});
