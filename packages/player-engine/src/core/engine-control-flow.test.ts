import { describe, expect, test } from 'vite-plus/test';
import { drawRandomOutcomes, type RandomDraws } from '../../../chart-model/src/index.ts';
import type { BeMusicJSON } from '../../../chart-source/src/index.ts';
import { parseChart, resolveBMSControlFlowWithDraws } from '../../../chart-parser/src/index.ts';
import type { BeMusicReplay } from '../replay/index.ts';
import { autoPlay, manualPlay } from '../test-support/virtual-player.ts';
import { getEngineScheduler } from './engine-clock.ts';
import type { PlayerOptions } from './engine.ts';

// Branch 1 puts a note on lane 11, branch 2 one on lane 12; the trailing `#SETRANDOM 3` only shows up in the summary.
const SOURCE = parseChart(
  [
    '#BPM 120',
    '#WAV01 one.wav',
    '#RANDOM 2',
    '#IF 1',
    '#00111:01',
    '#ENDIF',
    '#IF 2',
    '#00112:01',
    '#ENDIF',
    '#ENDRANDOM',
    '#SETRANDOM 3',
    '#ENDRANDOM',
  ].join('\n'),
  'bms',
);

const drawsFor = (value: number): RandomDraws => [
  { command: 'RANDOM', range: 2, value },
  { command: 'SETRANDOM', range: 1, value: 3 },
];

interface PlayResult {
  notes: string[];
  output: string;
  resolved: BeMusicJSON | undefined;
}

async function play(
  run: typeof autoPlay,
  chart: BeMusicJSON,
  options: Pick<PlayerOptions, 'randomDraws'>,
): Promise<PlayResult> {
  let replay: BeMusicReplay | undefined;
  let output = '';
  let resolved: BeMusicJSON | undefined;
  await run(chart, {
    ...options,
    speed: 64,
    leadInMs: 0,
    audio: false,
    tui: false,
    laneModeExtension: '.bme',
    writeOutput: (text) => {
      output += text;
    },
    onResolvedChart: (json) => {
      resolved = json;
    },
    onReplayRecorded: (recorded) => {
      replay = recorded;
    },
  });
  return { notes: replay!.chart.notes.map((note) => note.channel), output, resolved };
}

describe('engine control flow', () => {
  for (const [name, run] of [
    ['autoPlay', autoPlay],
    ['manualPlay', manualPlay],
  ] as const) {
    test(`${name} plays exactly the branch of the draws it is handed with a source chart`, async () => {
      for (const value of [1, 2]) {
        const result = await play(run, SOURCE, { randomDraws: drawsFor(value) });
        expect(result.notes).toEqual([value === 1 ? '11' : '12']);
        expect(result.resolved?.bms.controlFlow).toEqual([]);
        expect(result.output).toContain(`RANDOM #1 ${value}/2  #2 3/3`);
      }
    });

    test(`${name} plays a resolved chart as is and reports the draws it was resolved with`, async () => {
      const draws = drawRandomOutcomes(SOURCE, () => 0.9);
      const resolved = resolveBMSControlFlowWithDraws(SOURCE, draws);
      const result = await play(run, resolved, { randomDraws: draws });
      expect(result.notes).toEqual(['12']);
      expect(result.resolved).toEqual(resolved);
      expect(result.output).toContain('RANDOM #1 2/2  #2 3/3');
    });
  }

  for (const run of [autoPlay, manualPlay]) {
    test(`${run.name} refuses a chart that still carries control flow without draws instead of rolling it`, async () => {
      await expect(play(run, SOURCE, {})).rejects.toThrow(/randomDraws/u);
    });
  }

  test('plays a chart without control flow without draws', async () => {
    const plain = parseChart(['#BPM 120', '#WAV01 one.wav', '#00111:01'].join('\n'), 'bms');
    const result = await play(autoPlay, plain, {});
    expect(result.notes).toEqual(['11']);
    expect(result.output).not.toContain('RANDOM');
  });

  test('rejects draws that do not belong to the source chart', async () => {
    await expect(play(autoPlay, SOURCE, { randomDraws: drawsFor(3) })).rejects.toThrow(RangeError);
  });
});

describe('holding a manual play open after its chart', () => {
  test('reports the chart over once, keeps running, and ends normally when the host lets go', async () => {
    const chart = resolveBMSControlFlowWithDraws(SOURCE, drawsFor(1));
    const controller = new AbortController();
    let settledAt: number | undefined;
    let settledCount = 0;
    let endedAt: number | undefined;
    const summary = await manualPlay(chart, {
      speed: 64,
      leadInMs: 0,
      audio: false,
      tui: false,
      laneModeExtension: '.bme',
      writeOutput: () => {},
      holdAfterChart: {
        signal: controller.signal,
        onSettled: () => {
          settledCount += 1;
          settledAt = getEngineScheduler().now();
          // The host's outro: let go a little later.
          getEngineScheduler().setTimeout(() => controller.abort(), 120);
        },
      },
      onReplayRecorded: () => {
        endedAt = getEngineScheduler().now();
      },
    });
    expect(settledCount).toBe(1);
    // The play looks at the signal once a frame (60 a second): the first one after 120 ms is the eighth.
    expect(endedAt! - settledAt!).toBeCloseTo(8000 / 60, 3);
    // Letting go is not an interrupt: the play ends with its summary.
    expect(summary.total).toBe(1);
  });

  test('ends as soon as every note is judged when the host lets go before the chart is over', async () => {
    // One note in the first measure, then a background sound far later.
    const chart = parseChart(['#BPM 120', '#WAV01 one.wav', '#00111:01', '#20001:01'].join('\n'), 'bms');
    const controller = new AbortController();
    // The host lets go at once: the play still judges its note (missed: no input), then ends.
    controller.abort();
    let settledCount = 0;
    let replay: BeMusicReplay | undefined;
    let endedAt: number | undefined;
    const summary = await manualPlay(chart, {
      speed: 64,
      leadInMs: 0,
      audio: false,
      tui: false,
      laneModeExtension: '.bme',
      writeOutput: () => {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
        endedAt = getEngineScheduler().now();
      },
      holdAfterChart: {
        signal: controller.signal,
        onSettled: () => {
          settledCount += 1;
        },
      },
    });
    // The note at 0 s is missed within a few frames. The chart's last sound is at 400 s, 6.25 s away at x64.
    expect(endedAt).toBeLessThan(100);
    expect(settledCount).toBe(0);
    expect(summary.total).toBe(1);
    expect(summary.poor).toBe(1);
    // A complete play, not one given up.
    expect(replay?.play.end).toEqual({ reason: 'complete' });
  });
});
