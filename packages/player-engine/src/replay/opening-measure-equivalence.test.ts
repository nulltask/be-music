import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint, computePlayFingerprint, createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { applyOpeningMeasure, resolvePlayChart, type OpeningMeasure } from '../index.ts';
import type { RulesetId } from '../ruleset/index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { verifyReplayChart } from './chart-verification.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

/**
 * A play that opens with a blank measure (`applyOpeningMeasure`): live and re-judged it gives the same results under
 * every ruleset, its replay says how long the measure was, and its fingerprints stay those of the chart as written.
 */

const RULESETS: readonly RulesetId[] = ['lr2', 'beatoraja', 'dx'];
const CHART_PATH = 'chart.bms';
/** BPM 240: a measure lasts one second. A note at the very start, a long note, a mine, a STOP and a BPM change. */
const LINES = [
  '#PLAYER 1',
  '#BPM 240',
  '#TOTAL 200',
  '#LNOBJ ZZ',
  '#STOP01 48',
  '#WAV01 a.wav',
  '#00011:01000100',
  '#00012:00010000',
  '#00109:0001',
  '#00113:0100ZZ00',
  '#001D4:000A0000',
  '#00203:78',
  '#00211:01010101',
];

function press(presses: readonly [timeMs: number, channel: string][]): ReplayInputEvent[] {
  return presses
    .flatMap(([timeMs, channel]) => [
      { timeUs: timeMs * 1000, action: 'down' as const, channels: [channel], source: 0 },
      { timeUs: timeMs * 1000 + 40_000, action: 'up' as const, channels: [channel], source: 0 },
    ])
    .sort((left, right) => left.timeUs - right.timeUs)
    .map((event, seq) => ({ ...event, seq }));
}

async function play(
  openingMeasure: OpeningMeasure,
  ruleset: RulesetId,
  inputs: ReplayInputEvent[],
  lines: readonly string[] = LINES,
) {
  const source = parseBMS(lines.join('\n'));
  const resolved = resolvePlayChart(source, { random: () => 0, conditionalBranches: true });
  const played = applyOpeningMeasure(resolved, openingMeasure, { chartPath: CHART_PATH });
  const { replay } = await runRecordedPlay(played.chart, inputs, ruleset, {
    randomDraws: played.randomDraws,
    conditionalChart: played.conditionalChart,
    laneModeExtension: CHART_PATH,
    recordReplay: { sourceChart: source },
  });
  return {
    source,
    replay: parseReplay(serializeReplay(replay)),
    document: JSON.parse(JSON.stringify(createPlayFingerprintDocument(resolved.chart, { chartPath: CHART_PATH }))),
  };
}

describe.each(RULESETS)('a play that opens with a blank measure (%s)', (ruleset) => {
  // 10 ms before the note the chart starts with, then the rest of the first two measures.
  const inputs = press([
    [990, '11'],
    [1252, '12'],
    [1500, '11'],
    [3000, '13'],
  ]);

  test('takes an early press on the first note, and re-judges to the same results', async () => {
    const { replay } = await play('lr2', ruleset, inputs);
    expect(replay.chart.openingMeasureUs).toBe(1_000_000);
    expect(replay.chart.notes[0]).toMatchObject({ channel: '11', timeUs: 1_000_000 });
    const simulated = simulateReplay(replay, { ruleset });
    expect(simulated.judge).toEqual(replay.results!.native!.judge);
    expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
    expect(simulated.judge.pgreat).toBeGreaterThanOrEqual(3);
  });

  test('re-judges under every other ruleset as the chart written with the measure does', async () => {
    const { replay } = await play('lr2', ruleset, inputs);
    // The same chart with every line one measure on.
    const written = LINES.map((line) =>
      line.replace(
        /^#(\d{3})(?=..:)/u,
        (_match, measure: string) => `#${String(Number(measure) + 1).padStart(3, '0')}`,
      ),
    );
    const reference = await play('OFF', ruleset, inputs, written);
    expect(reference.replay.chart.openingMeasureUs).toBeUndefined();
    expect(replay.chart.notes).toEqual(reference.replay.chart.notes);
    for (const target of RULESETS)
      expect(simulateReplay(replay, { ruleset: target })).toEqual(
        simulateReplay(reference.replay, { ruleset: target }),
      );
  });

  test('keeps the fingerprints of the chart as written, and verifies against its document', async () => {
    const { source, replay, document } = await play('lr2', ruleset, inputs);
    expect(replay.chart.chartFingerprint).toBe(computeChartFingerprint(source, { chartPath: CHART_PATH }));
    expect(replay.chart.playFingerprint).toBe(computePlayFingerprint(source, { chartPath: CHART_PATH }));
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    const moved = structuredClone(replay);
    moved.chart.notes[1]!.timeUs += 5000;
    expect(verifyReplayChart(moved, document)).toMatchObject({ status: 'mismatch', reason: 'notes' });
    // A replay that names another length, or none, has its notes elsewhere than the chart does.
    for (const openingMeasureUs of [500_000, undefined]) {
      const forged = structuredClone(replay);
      forged.chart.openingMeasureUs = openingMeasureUs;
      expect(verifyReplayChart(forged, document)).toMatchObject({ status: 'mismatch' });
    }
  });

  test('plays the chart as written with OFF, and a replay of it says nothing about the measure', async () => {
    const { replay, document } = await play('OFF', ruleset, press([[0, '11']]));
    expect(replay.chart).not.toHaveProperty('openingMeasureUs');
    expect(replay.chart.notes[0]).toMatchObject({ channel: '11', timeUs: 0 });
    expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
    expect(simulateReplay(replay, { ruleset }).judge).toEqual(replay.results!.native!.judge);
  });
});

describe('the fingerprints of a play whose host does not pass the chart as loaded', () => {
  test.each([
    ['lr2', false],
    ['OFF', true],
  ] as const)('%s: recorded: %s', async (openingMeasure, recorded) => {
    const source = parseBMS(LINES.join('\n'));
    const { chart } = applyOpeningMeasure(resolvePlayChart(source), openingMeasure, { chartPath: CHART_PATH });
    const { replay } = await runRecordedPlay(chart, [], 'lr2', { laneModeExtension: CHART_PATH, recordReplay: {} });
    // The moved chart would name another chart than the one played, so its replay names none.
    expect(replay.chart.chartFingerprint).toBe(
      recorded ? computeChartFingerprint(source, { chartPath: CHART_PATH }) : undefined,
    );
    expect(replay.chart.playFingerprint).toBe(
      recorded ? computePlayFingerprint(source, { chartPath: CHART_PATH }) : undefined,
    );
  });
});

describe('a blank measure in front of #CONDITIONAL branches', () => {
  const lines = [
    '#BPM 240',
    '#WAV01 a.wav',
    '#00011:01010101',
    '#CONDITIONAL 2',
    '#WHEN MISS>0',
    '#00212:0101',
    '#DEFAULT',
    '#00213:0101',
    '#ENDCONDITIONAL',
  ];

  test.each([
    [
      'the default branch',
      press([
        [1000, '11'],
        [1250, '11'],
        [1500, '11'],
        [1750, '11'],
      ]),
      '13',
      'verified',
    ],
    ['another branch', [], '12', 'unchecked'],
  ] as const)('takes %s at its own time and re-judges to the same results', async (_name, inputs, lane, status) => {
    const { replay, document } = await play('lr2', 'lr2', [...inputs], lines);
    expect(replay.chart.conditionalBlocks).toHaveLength(1);
    expect(replay.chart.notes.filter((note) => note.channel === lane).map((note) => note.timeUs)).toEqual([
      3_000_000, 3_500_000,
    ]);
    expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toEqual(replay.results!.native!.judge);
    expect(verifyReplayChart(replay, document)).toMatchObject({ status });
  });
});

describe('chart.openingMeasureUs', () => {
  test('must be a positive number', async () => {
    const { replay } = await play('lr2', 'lr2', []);
    for (const value of [0, -1, '1000000', null]) {
      const text = JSON.stringify({ ...replay, chart: { ...replay.chart, openingMeasureUs: value } });
      expect(() => parseReplay(text)).toThrow(/^chart\.openingMeasureUs: expected a (positive|finite) number/);
    }
  });
});
