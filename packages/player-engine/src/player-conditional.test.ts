import { autoPlay, manualPlay } from './test-support/node-audio-player.ts';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';

// The engine writes to a mocked Node audio sink (shared state in test-support/player-fixtures.ts).
vi.mock('../../player-node-audio/src/audio-sink.ts', async () =>
  (await import('./test-support/player-fixtures.ts')).mockAudioSinkModule(),
);

import { parseBmson, parseChart } from '../../chart-parser/src/index.ts';
import { resolvePlayChart, resolveChartRulesetFacts } from './index.ts';
import { parseReplay, serializeReplay, simulateReplay, type BeMusicReplay } from './replay/index.ts';
import { resetAudioSinkState } from './test-support/player-fixtures.ts';

beforeEach(resetAudioSinkState);

/** Four taps in measure 1; from measure 3 a branch of three taps when `condition` holds, else one tap. */
function conditionalChart(condition: string): string {
  return [
    '#BPM 240',
    '#RANK 2',
    '#WAV01 a.wav',
    '#00111:01010101',
    '#CONDITIONAL 3',
    `#WHEN ${condition}`,
    '#00311:0101',
    '#00312:01',
    '#DEFAULT',
    '#00311:01',
    '#ENDCONDITIONAL',
  ].join('\n');
}

const base = { speed: 8, leadInMs: 0, audio: false, tui: false } as const;

describe('#CONDITIONAL in play', () => {
  test('a play counts the chart with its #DEFAULT branch', () => {
    const { chart, conditionalChart: all } = resolvePlayChart(parseChart(conditionalChart('AUTO==1')), {
      conditionalBranches: true,
    });
    expect(all?.bms.conditionalBlocks).toHaveLength(1);
    expect(chart.events.filter((event) => event.measure === 3)).toHaveLength(1);
    const facts = resolveChartRulesetFacts(chart);
    expect(facts.notes.normal).toBe(5);
  });

  test('AUTO play takes the branch whose condition holds and plays its notes', async () => {
    const {
      chart,
      randomDraws,
      conditionalChart: all,
    } = resolvePlayChart(parseChart(conditionalChart('AUTO==1')), { conditionalBranches: true });
    const summary = await autoPlay(chart, { ...base, auto: true, randomDraws, conditionalChart: all });
    expect(summary.perfect).toBe(7);
    expect(summary.poor).toBe(0);
  });

  test('AUTO counts a tap 250 ms before the block and excludes taps at the block', async () => {
    const source = conditionalChart('COMBO==4').replace('#00111', '#00211');
    const { chart, conditionalChart: all } = resolvePlayChart(parseChart(source), { conditionalBranches: true });
    expect((await autoPlay(chart, { ...base, auto: true, conditionalChart: all })).perfect).toBe(7);
  });

  test('a bmson chart plays its conditional_blocks branches', async () => {
    // At 240 BPM and resolution 240, a measure is 960 pulses: four taps in measure 1, the block at measure 3.
    const tap = (x: number, y: number) => ({ x, y, l: 0, c: false });
    const source = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 'T', init_bpm: 240, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'a.wav', notes: [tap(1, 960), tap(1, 1200), tap(1, 1440), tap(1, 1680)] }],
        conditional_blocks: [
          {
            y: 2880,
            branches: [
              {
                when: 'AUTO==1',
                sound_channels: [{ name: 'a.wav', notes: [tap(1, 2880), tap(1, 3360), tap(2, 2880)] }],
              },
              { default: true, sound_channels: [{ name: 'a.wav', notes: [tap(1, 2880)] }] },
            ],
          },
        ],
      }),
    );
    const { chart, randomDraws, conditionalChart: all } = resolvePlayChart(source, { conditionalBranches: true });
    expect(resolveChartRulesetFacts(chart).notes.normal).toBe(5);
    const summary = await autoPlay(chart, { ...base, auto: true, randomDraws, conditionalChart: all });
    expect(summary.perfect).toBe(7);
    // Without the branches it plays the default.
    const plain = resolvePlayChart(source);
    expect((await autoPlay(plain.chart, { ...base, auto: true, randomDraws: plain.randomDraws })).perfect).toBe(5);
  });

  test('without the branches a play keeps to #DEFAULT', async () => {
    const { chart, randomDraws } = resolvePlayChart(parseChart(conditionalChart('AUTO==1')));
    const summary = await autoPlay(chart, { ...base, auto: true, randomDraws });
    expect(summary.perfect).toBe(5);
  });

  test('a manual play records the branch taken and its replay re-judges it', async () => {
    const {
      chart,
      randomDraws,
      conditionalChart: all,
    } = resolvePlayChart(parseChart(conditionalChart('MISS>=4')), { conditionalBranches: true });
    let replay: BeMusicReplay | undefined;
    const summary = await manualPlay(chart, {
      ...base,
      randomDraws,
      conditionalChart: all,
      conditionalLamp: 4,
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    });
    // The four misses of measure 1 take the branch of three notes.
    expect(summary.poor).toBe(7);
    const parsed = parseReplay(serializeReplay(replay!));
    expect(parsed.chart.noteCount).toBe(5);
    expect(parsed.chart.conditionalBlocks).toEqual([{ timeUs: 3_000_000, defaultBranch: 1, branch: 0 }]);
    expect(parsed.chart.conditionalLamp).toBe(4);
    expect(parsed.chart.notes.filter((note) => note.conditional !== undefined)).toHaveLength(4);
    const lr2 = simulateReplay(parsed, { ruleset: 'lr2' });
    expect(lr2.judge.poor).toBe(7);
  });

  test('a branch whose condition fails leaves #DEFAULT in play', async () => {
    const {
      chart,
      randomDraws,
      conditionalChart: all,
    } = resolvePlayChart(parseChart(conditionalChart('MISS>=5')), { conditionalBranches: true });
    const summary = await manualPlay(chart, { ...base, randomDraws, conditionalChart: all });
    expect(summary.poor).toBe(5);
  });

  test('a replay plays the branch it recorded, whatever the values say', async () => {
    const {
      chart,
      randomDraws,
      conditionalChart: all,
    } = resolvePlayChart(parseChart(conditionalChart('MISS>=5')), { conditionalBranches: true });
    const summary = await manualPlay(chart, {
      ...base,
      randomDraws,
      conditionalChart: all,
      conditionalSelections: [0],
      replayInputs: [],
    });
    expect(summary.poor).toBe(7);
  });
});
