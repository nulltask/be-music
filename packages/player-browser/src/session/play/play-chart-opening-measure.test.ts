import { parseBMS } from '@be-music/chart-parser';
import { autoPlay } from '@be-music/player-engine';
import { parseReplay, serializeReplay, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { prepareChart } from './play-chart.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

/** BPM 240, so a measure lasts one second. A note at the chart's very start, and one a measure later. */
const SOURCE = '#BPM 240\n#WAV01 a.wav\n#00011:01\n#00112:01\n#00213:01';

const entry = (source = SOURCE, chartPath = 'song/chart.bme'): LibraryChart => ({
  id: 'chart',
  sourceId: 'source',
  sourceKind: 'directory',
  sourceLabel: 'Source',
  chartPath,
  directoryLabel: 'song',
  fileLabel: 'chart.bme',
  title: 'Chart',
  totalNotes: 3,
  chart: parseBMS(source),
});

function prepare(options: PlaySessionOptions = {}, chart: LibraryChart = entry()): PlaySession {
  const play = new PlaySession(options);
  play.chart = chart;
  prepareChart(play, chart);
  return play;
}

const seconds = (play: PlaySession): number[] => play.notes.map((note) => note.seconds);

/** A replay of `play` as the engine records it. */
async function record(play: PlaySession, chart: LibraryChart): Promise<BeMusicReplay> {
  let recorded: BeMusicReplay | undefined;
  await autoPlay(play.resolvedChart!, {
    writeOutput: () => undefined,
    speed: 16,
    leadInMs: 0,
    audio: false,
    tui: false,
    openingMeasureSeconds: -play.chartStartSeconds,
    recordReplay: { sourceChart: chart.chart, chartPath: chart.chartPath },
    onReplayRecorded: (replay) => {
      recorded = replay;
    },
  });
  return parseReplay(serializeReplay(recorded!));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a chart with a note at its very start', () => {
  test('plays from one measure before it unless the player leaves it as written', () => {
    for (const options of [{}, { openingMeasure: 'lr2' }] as const) {
      const play = prepare(options);
      expect(play.chartStartSeconds).toBe(-1);
      // The chart itself keeps its times.
      expect(seconds(play)).toEqual([0, 1, 2]);
      expect(play.resolvedPlayChart?.barLines).toEqual(prepare({ openingMeasure: 'OFF' }).resolvedPlayChart?.barLines);
    }
    const written = prepare({ openingMeasure: 'OFF' });
    expect(written.chartStartSeconds).toBe(0);
    expect(Object.is(written.chartStartSeconds, 0)).toBe(true);
  });

  test('a chart that starts with a rest starts with its chart', () => {
    expect(prepare({}, entry('#BPM 240\n#WAV01 a.wav\n#00001:01\n#00111:01')).chartStartSeconds).toBe(0);
  });

  test('channel 17 of a .pms chart is one of its notes', () => {
    const source = '#BPM 240\n#WAV01 a.wav\n#00017:01\n#00111:01';
    expect(prepare({}, entry(source, 'song/chart.pms')).chartStartSeconds).toBe(-1);
    expect(prepare({}, entry(source)).chartStartSeconds).toBe(0);
  });

  test.each(['lr2', 'OFF'] as const)(
    'playback and a retry with the same notes follow the replay recorded with %s, whatever the option says',
    async (openingMeasure) => {
      const chart = entry();
      const first = prepare({ openingMeasure }, chart);
      const replay = await record(first, chart);
      expect(replay.play.openingMeasureUs).toBe(openingMeasure === 'lr2' ? 1_000_000 : undefined);
      const other = openingMeasure === 'lr2' ? 'OFF' : 'lr2';
      for (const options of [{ replay }, { fixedArrangement: replay }])
        expect(prepare({ openingMeasure: other, ...options }, chart).chartStartSeconds).toBe(first.chartStartSeconds);
    },
  );

  test('the clock runs from that measure until the first frame of the engine', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(5000);
    const play = prepare();
    play.startTime = 5000;
    const at = (ms: number) => {
      now.mockReturnValue(5000 + ms);
      const second = play.currentSeconds();
      return { second, beat: play.currentBeat(second), chartMs: play.resolveChartMs() };
    };
    expect(at(0)).toEqual({ second: -1, beat: -4, chartMs: 0 });
    expect(at(500)).toEqual({ second: -0.5, beat: -2, chartMs: 500 });
    expect(at(1000)).toEqual({ second: 0, beat: 0, chartMs: 1000 });
    expect(at(1250)).toEqual({ second: 0.25, beat: 1, chartMs: 1250 });
    // The intro stands where the play starts.
    play.startTime = Number.POSITIVE_INFINITY;
    expect(play.currentBeat(play.currentSeconds())).toBe(-4);
  });

  test('a PRACTICE range keeps the notes it was picked on', () => {
    const practiceRange = { startMs: 1000, endMs: 2000, gauge: 'NORMAL', startGauge: 20 } as const;
    for (const openingMeasure of ['lr2', 'OFF'] as const) {
      const play = prepare({ openingMeasure, practice: true, practiceRange });
      expect(play.notes.map((note) => [note.channel, note.seconds])).toEqual([['12', 1]]);
    }
  });

  test('that measure runs at the header BPM, which HS-FIX does not count', () => {
    const chart = entry('#BPM 60\n#BPM01 240\n#WAV01 a.wav\n#00008:01\n#00011:01\n#00111:01');
    const play = prepare({}, chart);
    expect(play.chartStartSeconds).toBe(-4);
    expect(play.nowBPM(-1)).toBe(60);
    expect(play.nowBPM(0)).toBe(240);
    for (const hsFix of ['MINBPM', 'MAXBPM'] as const)
      expect(prepare({ hsFix }, chart).playState.view.hiSpeed.multiplier).toBe(
        prepare({ hsFix, openingMeasure: 'OFF' }, chart).playState.view.hiSpeed.multiplier,
      );
  });
});
