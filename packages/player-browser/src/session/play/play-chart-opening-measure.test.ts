import { parseBMS } from '@be-music/chart-parser';
import { autoPlay } from '@be-music/player-engine';
import { parseReplay, serializeReplay, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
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
    recordReplay: { sourceChart: chart.chart, chartPath: chart.chartPath },
    onReplayRecorded: (replay) => {
      recorded = replay;
    },
  });
  return parseReplay(serializeReplay(recorded!));
}

describe('a chart with a note at its very start', () => {
  test('plays a measure later unless the player leaves it as written', () => {
    const moved = prepare();
    expect(seconds(moved)).toEqual([1, 2, 3]);
    expect(moved.resolvedPlayChart?.barLines).toEqual([4, 8, 12]);
    expect(seconds(prepare({ openingMeasure: 'lr2' }))).toEqual([1, 2, 3]);
    expect(seconds(prepare({ openingMeasure: 'OFF' }))).toEqual([0, 1, 2]);
  });

  test('a chart that starts with a rest is not moved', () => {
    expect(seconds(prepare({}, entry('#BPM 240\n#WAV01 a.wav\n#00001:01\n#00111:01')))).toEqual([1]);
  });

  test('channel 17 of a .pms chart is one of its notes', () => {
    const source = '#BPM 240\n#WAV01 a.wav\n#00017:01\n#00111:01';
    expect(seconds(prepare({}, entry(source, 'song/chart.pms')))).toEqual([1, 2]);
  });

  test.each(['lr2', 'OFF'] as const)(
    'playback and a retry with the same notes follow the replay recorded with %s, whatever the option says',
    async (openingMeasure) => {
      const chart = entry();
      const first = prepare({ openingMeasure }, chart);
      const replay = await record(first, chart);
      expect(replay.chart.openingMeasureUs).toBe(openingMeasure === 'lr2' ? 1_000_000 : undefined);
      const other = openingMeasure === 'lr2' ? 'OFF' : 'lr2';
      expect(seconds(prepare({ openingMeasure: other, replay }, chart))).toEqual(seconds(first));
      expect(seconds(prepare({ openingMeasure: other, fixedArrangement: replay }, chart))).toEqual(seconds(first));
    },
  );

  test('a stitched NONSTOP course moved its first stage already', () => {
    const play = prepare({ nonstop: { stages: [] } as unknown as PlaySessionOptions['nonstop'] });
    expect(seconds(play)).toEqual([0, 1, 2]);
  });

  test('a PRACTICE range keeps the notes it was picked on', () => {
    const practiceRange = { startMs: 1000, endMs: 2000, gauge: 'NORMAL', startGauge: 20 } as const;
    const written = prepare({ openingMeasure: 'OFF', practice: true, practiceRange });
    expect(written.practiceRange).toBe(practiceRange);
    expect(written.notes.map((note) => [note.channel, note.seconds])).toEqual([['12', 1]]);
    const moved = prepare({ practice: true, practiceRange });
    expect(moved.practiceRange).toEqual({ ...practiceRange, startMs: 2000, endMs: 3000 });
    expect(moved.notes.map((note) => [note.channel, note.seconds])).toEqual([['12', 2]]);
  });

  test('HS-FIX reads the BPMs of the chart, not the header BPM the blank measure runs at', () => {
    const source = '#BPM 60\n#BPM01 240\n#WAV01 a.wav\n#00008:01\n#00011:01\n#00111:01';
    for (const hsFix of ['MINBPM', 'MAXBPM'] as const)
      expect(prepare({ hsFix }, entry(source)).playState.view.hiSpeed.multiplier).toBeCloseTo(
        prepare({ hsFix, openingMeasure: 'OFF' }, entry(source)).playState.view.hiSpeed.multiplier,
        9,
      );
  });
});
