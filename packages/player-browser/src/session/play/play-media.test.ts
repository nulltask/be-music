import { resolveChart, resolveReferencedBmsWAVResources } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { type BeMusicJSON, createEmptyJSON } from '@be-music/chart-source';
import { resolvePlayChart } from '@be-music/player-engine';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { beforeEach, expect, test, vi } from 'vite-plus/test';
import { loadMIDIFiles, planMIDIFiles } from '../../chart/midi-file.ts';
import { loadPlaySamples } from '../../chart/play-audio.ts';
import { loadPlayBGA } from '../../chart/play-bga.ts';
import { DeferredDroppedFile } from '../../collection/dropped-file.ts';
import { createChartSampleCache, type ChartSampleCache } from '../../runtime/chart-sample-cache.ts';
import { buildEngineAudio } from './play-engine-options.ts';
import type { PlayEngineContext } from './play-engine.ts';
import {
  decodeGuideSounds,
  hasLoadedBGA,
  isSilentJudgeTimingPlay,
  openPlayAudio,
  playRemoteBytes,
  prepareAudio,
  prepareBGA,
  type PlayMediaContext,
} from './play-media.ts';

vi.mock(import('../../chart/play-audio.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  loadPlaySamples: vi.fn(async () => false),
}));
vi.mock('../../chart/play-bga.ts', () => ({
  collectPlayVideoFiles: vi.fn(() => []),
  loadPlayBGA: vi.fn(async () => undefined),
  releaseVideo: vi.fn(),
}));
vi.mock(import('../../chart/midi-file.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  loadMIDIFiles: vi.fn(async () => []),
}));

function replayWith(judgeTimingAutoAdjust: unknown): BeMusicReplay {
  return {
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      options: { judgeTimingAutoAdjust },
    },
  } as unknown as BeMusicReplay;
}

/** `chart` as {@link PlayMediaContext.preparedChart} holds it. */
function preparedOf(chart: BeMusicJSON) {
  const resolved = resolveChart(chart);
  return { resolvedChart: resolved, defaultChart: resolved, everyBranch: resolved, totalSeconds: 2 };
}

/** What the engine's audio session, the one that sounds the play, gets of `media`. */
function engineAudio(media: PlayMediaContext) {
  return buildEngineAudio(media as unknown as PlayEngineContext, media.audioContext!, media.audioBus!);
}

/** A media context whose audio graph comes from a fake audio service. */
function context(
  options: Partial<PlayMediaContext['options']>,
  chartSamples: ChartSampleCache = createChartSampleCache(),
): PlayMediaContext {
  const audioBus = {
    bgmMixer: {},
    normalizationGain: 2,
    setNormalizationGain(value: number) {
      audioBus.normalizationGain = value;
    },
  };
  const handle = { audioContext: {}, audioBus, analyzer: undefined };
  return {
    options: { audio: { openPlayGraph: () => handle, chartSamples } as never, ...options },
    chart: { chart: createEmptyJSON('bms'), chartPath: 'a/chart.bms' } as never,
    source: {} as never,
    resolvedChart: createEmptyJSON('bms'),
    preparedChart: preparedOf(createEmptyJSON('bms')),
    disposed: false,
    tempo: 1,
    playbackTempo: 1,
    audioVolumes: { key: 1, bgm: 1 },
    audioCompressorParams: {},
    decodedSamples: new Map(),
    wavCmdVolumeMultipliers: new Map(),
  } as unknown as PlayMediaContext;
}

beforeEach(() => {
  vi.mocked(loadPlaySamples).mockClear();
  vi.mocked(loadMIDIFiles).mockClear();
});

test('a play is silent under LR2 SILENT: the selected mode live, the recorded one in a replay', () => {
  expect(isSilentJudgeTimingPlay({ judgeTimingAutoAdjust: 'LR2-SILENT' })).toBe(true);
  for (const mode of ['OFF', 'BEATORAJA', 'LR2-ON', undefined] as const)
    expect(isSilentJudgeTimingPlay({ judgeTimingAutoAdjust: mode })).toBe(false);
  expect(isSilentJudgeTimingPlay({ judgeTimingAutoAdjust: 'OFF', replay: replayWith('LR2-SILENT') })).toBe(true);
  expect(isSilentJudgeTimingPlay({ judgeTimingAutoAdjust: 'LR2-SILENT', replay: replayWith('LR2-ON') })).toBe(false);
});

test('a play opens its audio graph with no normalization until its own analysis settles', () => {
  const ctx = context({});
  expect(openPlayAudio(ctx)).toBe(true);
  expect((ctx.audioBus as unknown as { normalizationGain: number }).normalizationGain).toBe(1);
});

test('LR2 SILENT loads none of the chart’s samples, nor the guide sounds', async () => {
  const silent = context({ judgeTimingAutoAdjust: 'LR2-SILENT', guideSounds: { PG: { path: 'guide-pg.wav' } } });
  await prepareAudio(silent);
  expect(loadPlaySamples).not.toHaveBeenCalled();
  expect(engineAudio(silent)).toMatchObject({ decodedSamples: new Map(), guideSounds: new Map() });
  await prepareAudio(context({ judgeTimingAutoAdjust: 'LR2-ON' }));
  expect(loadPlaySamples).toHaveBeenCalledTimes(1);
});

test('a play decodes through the audio service’s chart sample cache', async () => {
  const chartSamples = createChartSampleCache();
  await prepareAudio(context({}, chartSamples));
  expect(vi.mocked(loadPlaySamples).mock.calls[0]![0].sampleCache).toBe(chartSamples);
});

test('LR2 SILENT releases the samples kept for another chart', async () => {
  const chartSamples = createChartSampleCache();
  const kick = {};
  chartSamples
    .claim({ source: {}, chartPath: 'b/chart.bms', sampleRate: 48_000 }, [kick])
    .set(kick, { buffer: {} as AudioBuffer });
  await prepareAudio(context({ judgeTimingAutoAdjust: 'LR2-SILENT' }, chartSamples));
  expect(chartSamples.size).toBe(0);
});

test('keep-pitch decodes at the effective chart and player rate', async () => {
  const media = { ...context({ tempoPitchMode: 'keep-pitch' }), tempo: 1.25, playbackTempo: 2.5 };
  await prepareAudio(media);
  expect(vi.mocked(loadPlaySamples).mock.calls[0]?.[0]).toMatchObject({
    tempo: 2.5,
    tempoPitchMode: 'keep-pitch',
  });
});

test('the chart’s #MIDIFILE reaches the engine’s audio session, rendered at the play tempo when the pitch is kept', async () => {
  const chart = createEmptyJSON('bms');
  chart.bms.midiFile = 'song.mid';
  const file = { event: planMIDIFiles(chart)[0]!.event, seconds: 0, buffer: {} as AudioBuffer };
  vi.mocked(loadMIDIFiles).mockResolvedValue([file]);
  const media = { ...context({ tempoPitchMode: 'keep-pitch' }), resolvedChart: chart, playbackTempo: 1.5 };
  await prepareAudio(media);
  expect(vi.mocked(loadMIDIFiles).mock.calls[0]![0]).toEqual(planMIDIFiles(chart, { keepPitchTempo: 1.5 }));
  expect(media.midiFiles).toEqual([file]);
  expect(engineAudio(media).midiFiles).toEqual([file]);

  // The playback rate follows the tempo otherwise, and LR2 SILENT plays nothing of the chart.
  await prepareAudio({ ...media, options: context({ tempoPitchMode: 'pitch' }).options });
  expect(vi.mocked(loadMIDIFiles).mock.calls[1]![0]).toEqual(planMIDIFiles(chart));
  await prepareAudio({ ...media, options: context({ judgeTimingAutoAdjust: 'LR2-SILENT' }).options });
  expect(vi.mocked(loadMIDIFiles).mock.calls[2]![0]).toEqual([]);
  vi.mocked(loadMIDIFiles).mockResolvedValue([]);
});

test('the guide sounds are decoded through the audio service: the ones the set has and that decode', async () => {
  const buffer = (id: number) => ({ id }) as unknown as AudioBuffer;
  const decodeSound = vi.fn(async (sound: { path?: string }) =>
    sound.path === 'guide-pg.wav' ? buffer(1) : sound.path === 'guide-ms.wav' ? buffer(6) : undefined,
  );
  const decoded = await decodeGuideSounds(
    { decodeSound },
    { PG: { path: 'guide-pg.wav' }, GR: { path: 'missing.wav' }, MS: { path: 'guide-ms.wav' } },
  );
  expect([...decoded.keys()].sort()).toEqual(['MS', 'PG']);
  expect(decoded.get('PG')).toEqual(buffer(1));
  // A sound that fails to decode is left out, and no service or no sounds give none.
  const failing = { decodeSound: vi.fn(async () => Promise.reject(new Error('decode'))) };
  expect((await decodeGuideSounds(failing, { PG: { path: 'guide-pg.wav' } })).size).toBe(0);
  expect((await decodeGuideSounds(undefined, { PG: { path: 'guide-pg.wav' } })).size).toBe(0);
  expect((await decodeGuideSounds({ decodeSound }, undefined)).size).toBe(0);
});

test('the guide sounds reach the engine’s audio session, which plays them as the engine judges', async () => {
  const great = {} as AudioBuffer;
  const media = context({ guideSounds: { GR: { path: 'guide-gr.wav' } } });
  (media.options.audio as unknown as { decodeSound: unknown }).decodeSound = async () => great;
  await prepareAudio(media);
  expect(engineAudio(media).guideSounds).toEqual(new Map([['GR', great]]));
});

test('a BGA counts as loaded once any image, layer image or video is in', () => {
  const empty = { bgaTextures: new Map(), bgaLayerTextures: new Map(), bgaVideos: new Map() };
  expect(hasLoadedBGA(empty as never)).toBe(false);
  expect(hasLoadedBGA({ ...empty, bgaTextures: new Map([['01', {}]]) } as never)).toBe(true);
  expect(hasLoadedBGA({ ...empty, bgaLayerTextures: new Map([['02', {}]]) } as never)).toBe(true);
  expect(hasLoadedBGA({ ...empty, bgaVideos: new Map([['03', {}]]) } as never)).toBe(true);
});

test('a chart without a BGA is never marked as missing one', async () => {
  const ctx = { ...context({}), hasBGA: false, bgaMissing: true } as PlayMediaContext;
  await prepareBGA(ctx);
  expect(ctx.bgaMissing).toBe(false);
});

test('marks the BGA missing when the chart names one but none of its files loads, and not when one does', async () => {
  const bgaContext = () =>
    ({
      ...context({}),
      resolvedChart: createEmptyJSON(),
      source: { files: new Map() },
      hasBGA: true,
      bgaMissing: false,
      bgaTimeline: { base: [], layer: [], poor: [] },
      bgaTextures: new Map(),
      bgaLayerTextures: new Map(),
      bgaVideos: new Map(),
      bgaSubRegionOrigins: new Map(),
      preparePixiUpload: async () => undefined,
    }) as unknown as PlayMediaContext;
  const missing = bgaContext();
  await prepareBGA(missing);
  expect(missing.bgaMissing).toBe(true);

  vi.mocked(loadPlayBGA).mockImplementationOnce(async ({ into }) => {
    into.videos.set('01', { video: {} as HTMLVideoElement, objectURL: 'blob:video' });
  });
  const loaded = bgaContext();
  await prepareBGA(loaded);
  expect(loaded.bgaMissing).toBe(false);
});

test('sets the BGA overflow the chart declares once the BGA has loaded', async () => {
  const chart = createEmptyJSON();
  chart.bms.bgaOverflow = 'Y';
  const ctx = {
    ...context({}),
    resolvedChart: chart,
    source: { files: new Map() },
    hasBGA: true,
    bgaMissing: false,
    bgaOverflow: undefined,
    bgaTimeline: { base: [], layer: [], poor: [] },
    bgaTextures: new Map(),
    bgaLayerTextures: new Map(),
    bgaVideos: new Map(),
    bgaSubRegionOrigins: new Map(),
    preparePixiUpload: async () => undefined,
  } as unknown as PlayMediaContext;
  await prepareBGA(ctx);
  expect(ctx.bgaOverflow).toEqual({ up: true, baseWidth: 256, baseHeight: 256 });
});

test('a `#CONDITIONAL` play loads the key-bound BGA of every branch', async () => {
  const lines = [
    '#BMP01 a.bmp',
    '#SWBGA01 100:400:11:0:255,255,255,255 01',
    '#SWBGA02 100:400:11:0:255,255,255,255 01',
  ];
  const block = ['#CONDITIONAL 1', '#WHEN COMBO>=9', '#001A5:01', '#DEFAULT', '#001A5:02', '#ENDCONDITIONAL'];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...lines, '#00211:01', ...block].join('\n')), {
    conditionalBranches: true,
  });
  const media = {
    ...context({}),
    source: { files: new Map() },
    hasBGA: true,
    bgaTextures: new Map(),
    bgaLayerTextures: new Map(),
    bgaVideos: new Map(),
    resolvedChart: chart,
    conditionalChart,
    preparedChart: preparedOf(chart),
    preparePixiUpload: async () => undefined,
  };
  await prepareBGA(media as unknown as PlayMediaContext);
  const loaded = vi.mocked(loadPlayBGA).mock.lastCall![0].keyBoundBGACues!;
  expect(loaded.map((cue) => cue.definitionId)).toEqual(['01', '02']);
});

test('a `#CONDITIONAL` play loads the samples of every branch, and counts their downloads', async () => {
  const lines = ['#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav', '#WAV04 d.wav', '#00111:01'];
  const block = ['#CONDITIONAL 2', '#WHEN AUTO==1', '#00211:02', '#DEFAULT', '#00211:03', '#ENDCONDITIONAL'];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...lines, ...block].join('\n')), {
    conditionalBranches: true,
  });
  const files = ['a.wav', 'b.wav', 'c.wav', 'd.wav'].map(
    (path, index) => new DeferredDroppedFile({ name: path, file: () => undefined }, path, 10 ** index),
  );
  const media = {
    ...context({}),
    source: { files: new Map(files.map((file) => [file.name, file])) },
    chart: { chart, chartPath: 'chart.bms' },
    hasBGA: false,
    resolvedChart: chart,
    conditionalChart,
    preparedChart: preparedOf(chart),
  } as unknown as PlayMediaContext;
  await prepareAudio(media);
  const loaded = vi.mocked(loadPlaySamples).mock.lastCall![0].chart;
  expect(Object.keys(resolveReferencedBmsWAVResources(loaded))).toEqual(['01', '02', '03']);
  expect(playRemoteBytes(media)).toEqual({ samples: 111, bga: 0 });
});
