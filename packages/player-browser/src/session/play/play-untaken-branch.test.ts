import { parseChart } from '@be-music/chart-parser';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { computeBeatorajaBPMGraph } from '../../chart/beatoraja/bpm-graph.ts';
import { resolvePlayWindowSamples } from '../../chart/play-audio.ts';
import { DEFAULT_COMPRESSOR_PARAMS } from '../../runtime/audio-bus.ts';
import { planLoudnessMix } from '../../runtime/loudness-render.ts';
import { decodedSampleKey } from '../../runtime/web-audio-session.ts';
import { prepareChart } from './play-chart.ts';
import { resetPlayLoudnessState, startPlayLoudnessAnalysis } from './play-loudness.ts';
import { practiceSampleWindow } from './play-media.ts';
import { PlaySession } from './play-session.ts';

vi.mock(import('../../runtime/loudness-render.ts'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, planLoudnessMix: vi.fn(actual.planLoudnessMix) };
});

afterEach(() => resetPlayLoudnessState());

const HEAD = ['#BPM 120', '#TOTAL 200', '#WAV01 a.wav', '#WAV02 b.wav', '#BPM01 240', '#00111:01010101', '#00203:F0'];

/** A loaded play whose block, at measure `at`, holds `untaken` in a branch that the play as it starts is not in. */
function load(
  untaken: readonly string[],
  options: ConstructorParameters<typeof PlaySession>[0] = {},
  at = 3,
): PlaySession {
  const block = [`#CONDITIONAL ${at}`, '#WHEN MISS>=99', ...untaken, '#DEFAULT', '#00311:01', '#ENDCONDITIONAL'];
  const entry: LibraryChart = {
    id: 'untaken',
    sourceId: 'untaken',
    sourceLabel: 'Untaken',
    sourceKind: 'directory',
    chartPath: 'untaken.bms',
    directoryLabel: '',
    fileLabel: 'untaken.bms',
    title: 'Untaken',
    totalNotes: 5,
    chart: parseChart([...HEAD, ...block].join('\n'), 'bms'),
  };
  const play = new PlaySession({ judgeRuleset: 'beatoraja', ...options });
  play.chart = entry;
  prepareChart(play, entry);
  return play;
}

/** Seven notes at BPM 240, where the four of measure 1 are at BPM 120: more than the chart has at any other tempo. */
const NOTES = ['#00312:01010101010101'];

describe('what a play shows and measures as it starts leaves out the branches it is not in', () => {
  test('the main BPM', () => {
    expect(load(NOTES).chartBPMRange).toEqual(load([]).chartBPMRange);
    expect(load(NOTES).chartBPMRange).toMatchObject({ mainBPM: 120 });
  });

  test('the BPM graph', () => {
    const graph = (play: PlaySession) => computeBeatorajaBPMGraph(play.resolvedPlayChart!);
    expect(graph(load(NOTES))).toEqual(graph(load([])));
    expect(graph(load(NOTES))).toMatchObject({ mainBPM: 120 });
  });

  test('the mix the loudness is measured on', async () => {
    const analyzed = async (untaken: readonly string[]) => {
      const { options, preparedChart } = load(untaken, { loudnessNormalization: true, loudnessAnalysisWaitMs: 1 });
      vi.mocked(planLoudnessMix).mockClear();
      const analysis = startPlayLoudnessAnalysis({
        options,
        preparedChart,
        disposed: false,
        audioBus: {
          getMode: () => 'split',
          getEngine: () => 'low-latency',
          getStageEnabled: () => true,
          getBusVolume: () => 1,
          getCompressorParams: (compressor: 'key') => DEFAULT_COMPRESSOR_PARAMS[compressor],
          getMasterGain: () => 1,
        },
        decodedSamples: new Map(['a.wav', 'b.wav'].map((path) => [decodedSampleKey(path), { duration: 2 }])),
        wavCmdVolumeMultipliers: new Map(),
        midiFiles: [],
        tempo: 1,
        playbackTempo: 1,
      } as unknown as Parameters<typeof startPlayLoudnessAnalysis>[0]);
      analysis!.skip();
      await analysis!.settled;
      const plan = vi.mocked(planLoudnessMix).mock.results[0]!.value as ReturnType<typeof planLoudnessMix>;
      return plan.sounds.map(({ sampleKey, outputSeconds }) => `${sampleKey}@${outputSeconds}`);
    };
    const sounds = await analyzed(['#01001:02']);
    expect(sounds).toEqual(await analyzed([]));
    expect(sounds).toHaveLength(5);
  });
});

describe('a PRACTICE play of picked bars decodes', () => {
  /** The samples decoded whatever their length, and those decoded when they are long enough to ring into the play. */
  const decoded = (untaken: readonly string[]) => {
    // Measures 2 and 3; the play starts a bar before them.
    const practiceRange = { startMs: 4000, endMs: 6000, gauge: 'NORMAL', startGauge: 20 } as const;
    const { inWindow, before } = resolvePlayWindowSamples(
      practiceSampleWindow(load(untaken, { practiceRange }, 0))!.window,
    );
    return { inWindow: [...inWindow].sort(), before: [...before.keys()] };
  };

  test('the sounds of every branch by when they start', () => {
    expect(decoded(['#00301:02'])).toEqual({ inWindow: ['01', '02'], before: [] });
    expect(decoded(['#00001:02'])).toEqual({ inWindow: ['01'], before: ['02'] });
    expect(decoded(['#01001:02'])).toEqual({ inWindow: ['01'], before: [] });
  });

  test('a sound from before them whatever its length, where a branch can speed the chart up', () => {
    // At BPM 240 the play starts a second after the sound of measure 0, not two.
    expect(decoded(['#00008:01', '#00001:02'])).toEqual({ inWindow: ['01', '02'], before: [] });
  });
});
