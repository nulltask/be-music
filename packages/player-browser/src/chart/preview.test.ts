import type { TimedSampleTrigger } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { createEmptyJSON } from '@be-music/chart-source';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { MIXER_HEADROOM_GAIN_LINEAR } from '../runtime/audio-bus.ts';
import { createChartSampleCache } from '../runtime/chart-sample-cache.ts';
import {
  CHART_PREVIEW_FALLBACK_FADE_OUT_SECONDS,
  CHART_PREVIEW_STOP_FADE_OUT_SECONDS,
  CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS,
  ChartPreviewEngine,
  type ChartPreviewTarget,
  collectChartPreviewTriggers,
  DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS,
  findFirstAudibleOffsetSeconds,
  LR2_PREVIEW_FOCUS_DELAY_MS,
  resolveChartPreviewLevel,
  resolveChartPreviewPath,
  resolveWindowStretchSegment,
  windowSampleNeeds,
  resolvePreviewFallbackFade,
  selectChartWindowCarryOvers,
  selectChartWindowTriggers,
} from './preview.ts';

const collectionMocks = vi.hoisted(() => ({
  loadAssetBytes: vi.fn(),
  resolveChartAudioAsset: vi.fn(),
}));

vi.mock('../collection/collection.ts', () => collectionMocks);

const stretchMocks = vi.hoisted(() => ({
  // A stretched sample is `rate` times shorter, marked so a test can tell it from the decoded one.
  stretchAudioBuffers: vi.fn(async (_context: unknown, buffers: readonly AudioBuffer[], rate: number) =>
    buffers.map(
      (buffer) =>
        ({
          ...(buffer as Partial<AudioBuffer>),
          duration: buffer.duration / rate,
          stretched: true,
        }) as unknown as AudioBuffer,
    ),
  ),
}));

vi.mock('../runtime/time-stretch.ts', () => stretchMocks);

const synthMocks = vi.hoisted(() => ({ loadBMDSynthSamples: vi.fn() }));

vi.mock('./bmd-synthesis.ts', () => synthMocks);

const midiMocks = vi.hoisted(() => ({ loadMIDIFiles: vi.fn() }));

vi.mock(import('./midi-file.ts'), async (importOriginal) => ({ ...(await importOriginal()), ...midiMocks }));

/**
 * Pure helpers plus a tiny fake-AudioContext harness for the chart-preview engine. The real asset lookup wiring is
 * already covered in collection-level tests; here we only need to observe preview scheduling behavior.
 */

function makeBMSChart(preview: string | undefined): BeMusicJSON {
  const json = createEmptyJSON('bms');
  if (preview !== undefined) {
    json.bms.preview = preview;
  }
  return json;
}

function makeBmsonChart(previewMusic: string | undefined): BeMusicJSON {
  const json = createEmptyJSON('bmson');
  if (previewMusic !== undefined) {
    json.bmson.info = { ...json.bmson.info, previewMusic };
  }
  return json;
}

interface FakeBufferSource {
  buffer: AudioBuffer | null;
  playbackRate: { value: number };
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function makeMockAudioBuffer(durationSeconds = 1): AudioBuffer {
  return { duration: durationSeconds, length: 44_100, numberOfChannels: 2, sampleRate: 44_100 } as AudioBuffer;
}

function makePreviewAudioMocks(): { audioContext: AudioContext; output: AudioNode; sources: FakeBufferSource[] } {
  const sources: FakeBufferSource[] = [];
  const makeGainNode = (): GainNode =>
    ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: {
        value: 1,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
    }) as unknown as GainNode;
  const audioContext = {
    currentTime: 0,
    createBufferSource: vi.fn(() => {
      const source: FakeBufferSource = {
        buffer: null,
        playbackRate: { value: 1 },
        onended: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source as unknown as AudioBufferSourceNode;
    }),
    createGain: vi.fn(makeGainNode),
    decodeAudioData: vi.fn(async () => makeMockAudioBuffer()),
  } as unknown as AudioContext;
  return { audioContext, output: makeGainNode() as unknown as AudioNode, sources };
}

function makePreviewTarget(chart: BeMusicJSON): ChartPreviewTarget {
  return {
    chart: {
      id: 'song',
      sourceId: 'source',
      sourceLabel: 'source',
      sourceKind: 'files',
      chartPath: 'song/test.bms',
      directoryLabel: 'song',
      fileLabel: 'test.bms',
      title: 'test',
      totalNotes: 0,
      chart,
    },
    source: {
      id: 'source',
      kind: 'files',
      label: 'source',
      files: new Map(),
    },
  };
}

beforeEach(() => {
  collectionMocks.loadAssetBytes.mockReset();
  collectionMocks.resolveChartAudioAsset.mockReset();
  collectionMocks.loadAssetBytes.mockResolvedValue(new Uint8Array([1, 2, 3]));
  collectionMocks.resolveChartAudioAsset.mockImplementation((_source, _chartPath, path) => ({ path }));
  synthMocks.loadBMDSynthSamples.mockReset();
  synthMocks.loadBMDSynthSamples.mockResolvedValue(undefined);
  midiMocks.loadMIDIFiles.mockReset();
  midiMocks.loadMIDIFiles.mockResolvedValue([]);
});

describe('resolveChartPreviewPath', () => {
  test('returns `#PREVIEW` from a BMS chart', () => {
    const chart = makeBMSChart('preview.ogg');
    expect(resolveChartPreviewPath(chart)).toBe('preview.ogg');
  });

  test('returns `info.preview_music` from a bmson chart', () => {
    const chart = makeBmsonChart('preview/intro.wav');
    expect(resolveChartPreviewPath(chart)).toBe('preview/intro.wav');
  });

  test('prefers BMS `#PREVIEW` over bmson `previewMusic` if both fields are populated', () => {
    // Charts can theoretically be re-serialized from one format to another and end up with both populated; pin the
    // priority so the behavior stays predictable.
    const chart = createEmptyJSON('bms');
    chart.bms.preview = 'bms.wav';
    chart.bmson.info = { ...chart.bmson.info, previewMusic: 'bmson.wav' };
    expect(resolveChartPreviewPath(chart)).toBe('bms.wav');
  });

  test('returns undefined when neither field is set', () => {
    expect(resolveChartPreviewPath(createEmptyJSON('bms'))).toBeUndefined();
    expect(resolveChartPreviewPath(createEmptyJSON('bmson'))).toBeUndefined();
  });

  test('treats an empty string as "unset"', () => {
    // The parser preserves the literal value; an empty `#PREVIEW` line shouldn't masquerade as a preview path. The
    // engine uses this helper directly so the empty-string check has to live here, not in the engine.
    const chart = makeBMSChart('');
    expect(resolveChartPreviewPath(chart)).toBeUndefined();
  });
});

describe('collectChartPreviewTriggers', () => {
  test('returns an empty array for a non-positive cutoff', () => {
    // Exposed as a guard so a misconfigured engine (`fallbackDurationSeconds: 0`) silently does no work rather than
    // scheduling every trigger up to t=0.
    const chart = createEmptyJSON('bms');
    expect(collectChartPreviewTriggers(chart, 0)).toEqual([]);
    expect(collectChartPreviewTriggers(chart, -5)).toEqual([]);
    expect(collectChartPreviewTriggers(chart, Number.NaN)).toEqual([]);
  });

  test('returns an empty array for a chart with no events', () => {
    expect(collectChartPreviewTriggers(createEmptyJSON('bms'), 30)).toEqual([]);
  });

  test('filters triggers strictly inside the cutoff window and sorts them by seconds', () => {
    // Build a tiny chart with a few BGM events. We don't need the parser to wire the resolver — `collectSampleTriggers`
    // walks the events array and the timing resolver maps measure positions to seconds. With BPM 120 and the default
    // measure length 1 (= 4 beats = 2 s), each measure adds 2 s.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [
      { index: 0, length: 1 },
      { index: 1, length: 1 },
      { index: 2, length: 1 },
    ];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 1, channel: '01', position: [0, 1], value: 'BB' },
      { measure: 2, channel: '01', position: [0, 1], value: 'CC' },
    ];
    chart.resources.wav = { AA: 'a.wav', BB: 'b.wav', CC: 'c.wav' };
    // Cutoff at 3 s = first two triggers (t=0, t=2). The third trigger sits at t=4 s which is outside the window.
    const triggers = collectChartPreviewTriggers(chart, 3);
    expect(triggers.map((trigger) => trigger.sampleKey)).toEqual(['AA', 'BB']);
    // Sorted by seconds ascending.
    expect(triggers[0]!.seconds).toBeLessThan(triggers[1]!.seconds);
  });

  test('includes visible keysounds but excludes invisible objects in fallback preview playback', () => {
    // The fallback is AUTO PLAY-style chart playback: visible keysounds are audible, but invisible objects only update
    // lane keysound state during gameplay and should not directly sound in AUTO/preview.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 0, channel: '11', position: [1, 4], value: 'BB' },
      { measure: 0, channel: '31', position: [1, 2], value: 'CC' },
      { measure: 0, channel: '51', position: [3, 4], value: 'DD' },
    ];
    chart.resources.wav = { AA: 'bgm.wav', BB: 'visible.wav', CC: 'invisible.wav', DD: 'long-note.wav' };

    const triggers = collectChartPreviewTriggers(chart, 3);
    expect(triggers.map((trigger) => trigger.channel)).toEqual(['01', '11', '51']);
    expect(triggers.map((trigger) => trigger.sampleKey)).toEqual(['AA', 'BB', 'DD']);
  });

  test('drops triggers past a negative-BPM reversal but keeps BGM on the reversal tick (LR2 op order)', () => {
    // A negative `#BPMxx` (channel 08) arms `TimingResolver.reversal`; gameplay's event pump freezes there. LR2 sorts
    // same-tick events by op, so the BGM (op 1) on the reversal tick still fires while a lane sound (op 11) beside it
    // and everything later stay silent — the select-scene preview matches. BPM 120 → each default-length measure =
    // 4 beats = 2 s; timing integrates the negative slot at |BPM| so the measure-2 trigger still resolves to a finite
    // chart-time (t = 4 s) — it is the reversal, not the cutoff, that drops it.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [
      { index: 0, length: 1 },
      { index: 1, length: 1 },
      { index: 2, length: 1 },
    ];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' }, // t = 0 — audible.
      { measure: 0, channel: '01', position: [1, 2], value: 'BB' }, // t = 1 — audible.
      { measure: 1, channel: '08', position: [0, 1], value: 'NB' }, // reversal at t = 2 (beat 4).
      { measure: 1, channel: '01', position: [0, 1], value: 'CC' }, // t = 2 — BGM ON the reversal tick: audible.
      { measure: 1, channel: '11', position: [0, 1], value: 'EE' }, // t = 2 — lane sound on the tick: dropped.
      { measure: 2, channel: '01', position: [0, 1], value: 'DD' }, // t = 4 (|BPM| integration) — dropped.
    ];
    chart.resources.wav = { AA: 'a.wav', BB: 'b.wav', CC: 'c.wav', DD: 'd.wav', EE: 'e.wav' };
    chart.resources.bpm = { NB: -120 };

    // Cutoff well past every trigger — only the reversal filter can be responsible for the exclusions.
    const triggers = collectChartPreviewTriggers(chart, 30);
    expect(triggers.map((trigger) => trigger.sampleKey)).toEqual(['AA', 'BB', 'CC']);
  });

  test('excludes invisible objects on the extended 24-key lanes too', () => {
    // bmson `keyboard-24k` hidden notes (`key_channels`) become invisible objects on `3A`-`3Q` / `4A`-`4Q`.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '1A', position: [0, 1], value: 'BB' },
      { measure: 0, channel: '3A', position: [1, 4], value: 'CC' },
      { measure: 0, channel: '4Q', position: [1, 2], value: 'CC' },
    ];
    chart.resources.wav = { BB: 'visible.wav', CC: 'invisible.wav' };

    expect(collectChartPreviewTriggers(chart, 3).map((trigger) => trigger.channel)).toEqual(['1A']);
  });
});

describe('ChartPreviewEngine', () => {
  test('schedules visible fallback preview keysounds alongside BGM triggers', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 0, channel: '11', position: [1, 4], value: 'BB' },
      { measure: 0, channel: '31', position: [1, 2], value: 'CC' },
    ];
    chart.resources.wav = { AA: 'bgm.wav', BB: 'visible.wav', CC: 'invisible.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0, 0.5]);
    expect(collectionMocks.resolveChartAudioAsset.mock.calls.map((call) => call[2])).not.toContain('invisible.wav');
  });

  test('plays a .bmd chart’s synthesized sound for each object, as a play renders it', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 0, channel: '01', position: [1, 2], value: 'BB' },
    ];
    chart.resources.wav = { AA: 'P0 N60 V100 G48', BB: 'bgm.wav' };
    const synthesized = makeMockAudioBuffer(2);
    synthMocks.loadBMDSynthSamples.mockImplementation(async ({ resolved }) => ({
      byEvent: new Map(
        resolved.sampleTriggers
          .filter((trigger: TimedSampleTrigger) => trigger.event.value === 'AA')
          .map((trigger: TimedSampleTrigger) => [trigger.event, synthesized]),
      ),
      byDefinition: new Map(),
      voiceByEvent: new Map(),
    }));
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[0]!.buffer).toBe(synthesized);
    expect(sources[1]!.buffer).not.toBe(synthesized);
    expect(synthMocks.loadBMDSynthSamples.mock.calls[0]![0]).toMatchObject({ chartPath: 'song/test.bms' });
  });

  test('plays the chart’s MIDI file from its first sound, with the keysounds in time with it', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [{ measure: 1, channel: '11', position: [0, 1], value: 'AA' }];
    chart.resources.wav = { AA: 'key.wav' };
    chart.bms.midiFile = 'song.mid';
    // A bar of setup: silent for its first second.
    const pcm = new Float32Array(400).fill(0.5, 100);
    const buffer = Object.assign(makeMockAudioBuffer(4), { length: 400, sampleRate: 100, getChannelData: () => pcm });
    midiMocks.loadMIDIFiles.mockImplementation(async ([plan]) => [{ event: plan.event, seconds: 0, buffer }]);
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[0]!.buffer).toBe(buffer);
    const [startAt, offset] = sources[0]!.start.mock.calls[0]! as [number, number];
    expect(startAt).toBe(0);
    expect(offset).toBeCloseTo(1, 1);
    // The keysound at chart second 2 keeps its place against the file.
    expect(sources[1]!.start.mock.calls[0]![0]).toBeCloseTo(2 - offset, 6);
    expect(midiMocks.loadMIDIFiles.mock.calls[0]![1].preview.maxSeconds).toBe(3);
  });

  test('plays a slot that only #EXWAV declares', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [{ measure: 0, channel: '01', position: [0, 1], value: 'AA' }];
    chart.bms.exWAV = { AA: 'v 0 extended.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(collectionMocks.resolveChartAudioAsset.mock.calls.map((call) => call[2])).toContain('extended.wav');
  });

  test('stops the previous BMS source when the same WAV slot retriggers', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '11', position: [0, 1], value: 'AA' },
      { measure: 0, channel: '12', position: [1, 2], value: 'AA' },
    ];
    chart.resources.wav = { AA: 'same.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[0]!.start).toHaveBeenCalledWith(0, 0);
    expect(sources[0]!.stop).toHaveBeenCalledWith(1);
    expect(sources[1]!.start).toHaveBeenCalledWith(1, 0);
    // The later one only stops with the window.
    expect(sources[1]!.stop.mock.calls).toEqual([[3]]);
  });

  test('fades the fallback out over the window’s last seconds and stops every source at its end', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = Array.from({ length: 6 }, (_, index) => ({ index, length: 1 }));
    // A long BGM sample from the start, and a keysound inside the fade.
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 4, channel: '11', position: [0, 1], value: 'BB' },
    ];
    chart.resources.wav = { AA: 'bgm.wav', BB: 'key.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 10 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    const gains = vi
      .mocked(audioContext.createGain)
      .mock.results.map(
        (result) => (result.value as GainNode).gain as unknown as Record<string, ReturnType<typeof vi.fn>>,
      );
    for (const [index, source] of sources.entries()) {
      expect(source.stop).toHaveBeenCalledWith(10);
      expect(gains[index]!.setValueAtTime).toHaveBeenCalledWith(
        resolveChartPreviewLevel(chart),
        10 - CHART_PREVIEW_FALLBACK_FADE_OUT_SECONDS,
      );
      expect(gains[index]!.linearRampToValueAtTime).toHaveBeenCalledWith(0, 10);
    }
  });
});

describe('ChartPreviewEngine.focus with a #PREVIEW file', () => {
  /** A chart of the track in `song/` naming `preview`, at `#VOLWAV` `volWAV`. */
  function trackChart(id: string, preview: string, volWAV?: number): ChartPreviewTarget {
    const chart = makeBMSChart(preview);
    if (volWAV !== undefined) chart.bms.volWAV = volWAV;
    const target = makePreviewTarget(chart);
    return { ...target, chart: { ...target.chart, id, chartPath: `song/${id}.bms` } };
  }

  function silentPreviewMocks() {
    const mocks = makePreviewAudioMocks();
    // A buffer with no channels: no leading silence to skip.
    vi.mocked(mocks.audioContext.decodeAudioData).mockResolvedValue({
      duration: 5,
      length: 0,
      numberOfChannels: 0,
      sampleRate: 44_100,
    } as AudioBuffer);
    return mocks;
  }

  test('keeps the preview playing for another chart naming the same file, at its level', async () => {
    const { audioContext, output, sources } = silentPreviewMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.focus(trackChart('normal', 'preview.ogg'));
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    engine.focus(trackChart('hyper', 'PREVIEW.OGG', 50));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sources).toHaveLength(1);
    expect(sources[0]!.stop).not.toHaveBeenCalled();
    expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(1);
    const gain = vi.mocked(audioContext.createGain).mock.results[0]!.value as GainNode;
    expect(gain.gain.setTargetAtTime).toHaveBeenCalledWith(
      resolveChartPreviewLevel(trackChart('x', 'p', 50).chart.chart),
      0,
      expect.any(Number),
    );
  });

  test('starts over for another file, and for the same file after a stop', async () => {
    const { audioContext, output, sources } = silentPreviewMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.focus(trackChart('normal', 'preview.ogg'));
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    engine.focus(trackChart('another', 'other.ogg'));
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[0]!.stop).toHaveBeenCalled();

    engine.stop();
    engine.focus(trackChart('hyper', 'other.ogg'));
    await vi.waitFor(() => expect(sources).toHaveLength(3));
  });

  test('keeps a preview still loading for another chart naming the same file', async () => {
    const { audioContext, output, sources } = silentPreviewMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 50 });

    engine.focus(trackChart('normal', 'preview.ogg'));
    engine.focus(trackChart('hyper', 'preview.ogg'));
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(sources).toHaveLength(1);
    expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(1);
  });
});

describe('ChartPreviewEngine.focus without a #PREVIEW file', () => {
  /** A chart of the track in `song/`: a BGM hit at the start and a keysound on `lane`, sounding `key`. */
  function fallbackChart(id: string, lane = '11', key = 'key.wav'): ChartPreviewTarget {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 0, channel: lane, position: [1, 4], value: 'BB' },
    ];
    chart.resources.wav = { AA: 'bgm.wav', BB: key };
    const target = makePreviewTarget(chart);
    return { ...target, chart: { ...target.chart, id, chartPath: `song/${id}.bms` } };
  }

  test('keeps the fallback playing for another chart of the track that sounds the same', async () => {
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(fallbackChart('normal'));
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    // The same sounds on another lane.
    engine.focus(fallbackChart('hyper', '14'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sources).toHaveLength(2);
    for (const source of sources) expect(source.stop.mock.calls.length).toBeLessThanOrEqual(1);
    const gain = vi.mocked(audioContext.createGain).mock.results[0]!.value as GainNode;
    expect(gain.gain.linearRampToValueAtTime).not.toHaveBeenCalledWith(0, CHART_PREVIEW_STOP_FADE_OUT_SECONDS);
  });

  test('starts over for a chart that sounds otherwise, and once the fallback has played out', async () => {
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(fallbackChart('normal'));
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    engine.focus(fallbackChart('another', '11', 'snare.wav'));
    await vi.waitFor(() => expect(sources).toHaveLength(4));

    // Everything has ended (the first chart's faded out): the next chart sounding the same starts it again.
    for (const source of sources) source.onended?.();
    engine.focus(fallbackChart('hyper', '14', 'snare.wav'));
    await vi.waitFor(() => expect(sources).toHaveLength(6));
  });
});

describe('ChartPreviewEngine.playWindow', () => {
  function barChart(): BeMusicJSON {
    // 120 BPM: a bar is 2 s. A BGM hit on every bar line and a keysound halfway through bar 1.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = Array.from({ length: 4 }, (_, index) => ({ index, length: 1 }));
    chart.events = [
      ...[0, 1, 2, 3].map((measure) => ({ measure, channel: '01', position: [0, 1] as [number, number], value: 'AA' })),
      { measure: 1, channel: '11', position: [1, 2], value: 'BB' },
    ];
    chart.resources.wav = { AA: 'bgm.wav', BB: 'key.wav' };
    return chart;
  }

  test('sounds only what starts in the window, from its start, and fades out just past its end', async () => {
    const chart = barChart();
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.playWindow(makePreviewTarget(chart), { startSeconds: 2, endSeconds: 4 });

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    // The bar's line at once (after the scheduling margin), the keysound a second in.
    expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0.02, 1.02]);
    for (const source of sources)
      expect(source.stop).toHaveBeenCalledWith(2.02 + CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS);
  });

  test('fades the previous window out when another starts, and decodes a sample once per chart', async () => {
    const chart = barChart();
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    const target = makePreviewTarget(chart);

    engine.playWindow(target, { startSeconds: 2, endSeconds: 4 });
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    engine.playWindow(target, { startSeconds: 4, endSeconds: 6 });
    await vi.waitFor(() => expect(sources).toHaveLength(3));

    const firstGain = vi.mocked(audioContext.createGain).mock.results[0]!.value as GainNode;
    expect(firstGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, CHART_PREVIEW_STOP_FADE_OUT_SECONDS);
    expect(vi.mocked(audioContext.decodeAudioData)).toHaveBeenCalledTimes(2);
  });

  test('starts a sample from before the window that still sounds at its start partway, as a seek there does', async () => {
    // 120 BPM: a 4 s BGM sample from the chart's start still sounds 2 s in, at bar 1's line.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = Array.from({ length: 3 }, (_, index) => ({ index, length: 1 }));
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'LL' },
      { measure: 1, channel: '11', position: [1, 2], value: 'BB' },
    ];
    chart.resources.wav = { LL: 'long.wav', BB: 'key.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    vi.mocked(audioContext.decodeAudioData).mockImplementation(async (bytes: ArrayBuffer) =>
      makeMockAudioBuffer(new Uint8Array(bytes)[0] === 9 ? 4 : 1),
    );
    collectionMocks.loadAssetBytes.mockImplementation(
      async (entry: { path: string }) => new Uint8Array([entry.path === 'long.wav' ? 9 : 1]),
    );
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.playWindow(makePreviewTarget(chart), { startSeconds: 2, endSeconds: 4 });

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    // The long sample 2 s in at once, then the keysound a second later.
    expect(sources[0]!.start).toHaveBeenCalledWith(0.02, 2);
    expect(sources[1]!.start).toHaveBeenCalledWith(1.02, 0);
  });

  test('sounds the window at the play tempo, the pitch following: the samples sped up as LR2 plays them', async () => {
    const chart = barChart();
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.playWindow(makePreviewTarget(chart), { startSeconds: 2, endSeconds: 4, tempo: 2 });

    await vi.waitFor(() => expect(sources).toHaveLength(2));
    // Twice as fast: the keysound half a second in, the 2 s bar over in 1 s.
    expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0.02, 0.52]);
    expect(sources.map((source) => source.playbackRate.value)).toEqual([2, 2]);
    for (const source of sources)
      expect(source.stop).toHaveBeenCalledWith(1.02 + CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS);
    expect(stretchMocks.stretchAudioBuffers).not.toHaveBeenCalled();
  });

  test('sounds the window at the play tempo with the pitch kept: the samples stretched, once per tempo', async () => {
    const chart = barChart();
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    const target = makePreviewTarget(chart);
    const window = { startSeconds: 2, endSeconds: 4, tempo: 0.5, keepPitch: true, stretchAlgorithm: 'wsola' } as const;

    engine.playWindow(target, window);
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    // Half as fast: the keysound two seconds in, at the samples' own rate, on the stretched buffers.
    expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0.02, 2.02]);
    expect(sources.map((source) => source.playbackRate.value)).toEqual([1, 1]);
    expect(sources.every((source) => (source.buffer as unknown as { stretched?: boolean }).stretched)).toBe(true);
    // Both samples went to the stretcher in one batch, and the second window reuses them.
    expect(stretchMocks.stretchAudioBuffers).toHaveBeenCalledTimes(1);
    expect(stretchMocks.stretchAudioBuffers.mock.calls[0]![1]).toHaveLength(2);
    engine.playWindow(target, window);
    await vi.waitFor(() => expect(sources).toHaveLength(4));
    expect(stretchMocks.stretchAudioBuffers).toHaveBeenCalledTimes(1);
  });

  test('with the pitch kept, stretches no sample that has finished before the window', async () => {
    // Bar 2 [4, 6): the keysound at 3 s (a 1 s sample) has ended by 4 s; only the BGM hit on the bar line sounds.
    const { audioContext, output, sources } = makePreviewAudioMocks();
    stretchMocks.stretchAudioBuffers.mockClear();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    engine.playWindow(makePreviewTarget(barChart()), {
      startSeconds: 4,
      endSeconds: 6,
      tempo: 0.5,
      keepPitch: true,
      stretchAlgorithm: 'wsola',
    });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    // The bar's own batch holds the BGM hit alone; the background stretches the rest of the chart afterwards.
    expect(stretchMocks.stretchAudioBuffers.mock.calls[0]![1]).toHaveLength(1);
  });

  test('with the pitch kept, stretches only the part of a long sample the window sounds', async () => {
    // A 60 s song file started on bar 0's line: the window over bar 1 sounds its 2nd to 4th second.
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = Array.from({ length: 4 }, (_, index) => ({ index, length: 1 }));
    chart.events = [{ measure: 0, channel: '01', position: [0, 1], value: 'AA' }];
    chart.resources.wav = { AA: 'song.wav' };
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const song = {
      ...(makeMockAudioBuffer(60) as Partial<AudioBuffer>),
      length: 60 * 44_100,
      getChannelData: vi.fn(() => new Float32Array(60 * 44_100)),
    } as unknown as AudioBuffer;
    vi.mocked(audioContext.decodeAudioData).mockResolvedValue(song);
    const createBuffer = vi.fn(
      (channels: number, length: number, sampleRate: number) =>
        ({
          duration: length / sampleRate,
          length,
          numberOfChannels: channels,
          sampleRate,
          copyToChannel: vi.fn(),
        }) as unknown as AudioBuffer,
    );
    Object.assign(audioContext, { createBuffer });
    stretchMocks.stretchAudioBuffers.mockClear();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.playWindow(makePreviewTarget(chart), {
      startSeconds: 2,
      endSeconds: 4,
      tempo: 0.5,
      keepPitch: true,
      stretchAlgorithm: 'wsola',
    });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    // The part from 1.7 s to 4.4 s (the window, its fade and the pad) is stretched, not the whole minute.
    const [, [part]] = stretchMocks.stretchAudioBuffers.mock.calls[0]! as unknown as [unknown, AudioBuffer[]];
    expect(part!.duration).toBeCloseTo(2.7, 3);
    expect(createBuffer.mock.calls[0]![1]).toBeLessThan(2.71 * 44_100);
    // It starts 0.3 s into the stretched part, which plays half as fast: 0.6 s in.
    expect(sources[0]!.start.mock.calls[0]?.[1]).toBeCloseTo(0.6, 3);
  });

  test('stops with a focus on nothing, even though no chart was focused', async () => {
    const chart = barChart();
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });

    engine.playWindow(makePreviewTarget(chart), { startSeconds: 2, endSeconds: 4 });
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    engine.focus(undefined);

    const gain = vi.mocked(audioContext.createGain).mock.results[0]!.value as GainNode;
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, CHART_PREVIEW_STOP_FADE_OUT_SECONDS);
  });
});

describe('ChartPreviewEngine.prepareWindows decoding ahead', () => {
  /** 120 BPM: BGM at 0 s, a kick at 3 s and a hat at 7 s, each its own file. */
  function threeFileChart(): BeMusicJSON {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = Array.from({ length: 4 }, (_, index) => ({ index, length: 1 }));
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 1, channel: '11', position: [1, 2], value: 'BB' },
      { measure: 3, channel: '11', position: [1, 2], value: 'CC' },
    ];
    chart.resources.wav = { AA: 'bgm.ogg', BB: 'kick.wav', CC: 'hat.wav' };
    return chart;
  }

  /** One entry per path, as a source's files are: the cache keeps decodes by entry identity. */
  function stableEntries(): Map<string, { path: string }> {
    const entries = new Map<string, { path: string }>();
    collectionMocks.resolveChartAudioAsset.mockImplementation((_source, _chartPath, path: string) => {
      let entry = entries.get(path);
      if (entry === undefined) entries.set(path, (entry = { path }));
      return entry;
    });
    return entries;
  }

  const loadedPaths = (): string[] =>
    collectionMocks.loadAssetBytes.mock.calls.map((call) => (call[0] as { path: string }).path);

  test('decodes every sample of the chart, nearest the bars picked first, so a press decodes nothing', async () => {
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    const target = makePreviewTarget(threeFileChart());

    engine.prepareWindows(target, { tempo: 1 }, undefined, 6);
    await vi.waitFor(() => expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(3));
    // The hat (7 s) is nearest 6 s, then the kick (3 s), then the BGM (0 s).
    expect(loadedPaths()).toEqual(['hat.wav', 'kick.wav', 'bgm.ogg']);

    engine.playWindow(target, { startSeconds: 2, endSeconds: 4 });
    await vi.waitFor(() => expect(sources.length).toBeGreaterThan(0));
    expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(3);
  });

  test('stops decoding ahead when the picker closes, keeping what decoded', async () => {
    const { audioContext, output } = makePreviewAudioMocks();
    const pending: Array<() => void> = [];
    vi.mocked(audioContext.decodeAudioData).mockImplementation(
      () => new Promise((resolve) => pending.push(() => resolve(makeMockAudioBuffer()))),
    );
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    const target = makePreviewTarget(threeFileChart());

    engine.prepareWindows(target, { tempo: 1 }, undefined, 0);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    engine.prepareWindows(target, undefined);
    pending.splice(0).forEach((resolve) => resolve());
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Two at a time: the third never started.
    expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(2);
  });

  test('takes what a play decoded from the sample cache, and keeps its own decodes there for the play', async () => {
    const entries = stableEntries();
    const { audioContext, output } = makePreviewAudioMocks();
    Object.assign(audioContext, { sampleRate: 48_000 });
    const sampleCache = createChartSampleCache();
    const target = makePreviewTarget(threeFileChart());
    const key = { source: target.source, chartPath: target.chart.chartPath, sampleRate: 48_000 };
    // A play of the chart decoded the BGM.
    const bgm = makeMockAudioBuffer(30);
    const bgmEntry = { path: 'bgm.ogg' };
    entries.set('bgm.ogg', bgmEntry);
    sampleCache.claim(key, [bgmEntry]).set(bgmEntry, { buffer: bgm });
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, sampleCache });

    engine.prepareWindows(target, { tempo: 1 }, undefined, 0);
    await vi.waitFor(() => expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(2));
    expect(loadedPaths()).toEqual(['kick.wav', 'hat.wav']);

    // The next play of the chart finds every file decoded.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const play = sampleCache.claim(key, entries.values());
    expect(play.reused).toBe(3);
    expect(play.get(bgmEntry)?.buffer).toBe(bgm);
  });
});

describe('ChartPreviewEngine with #CONDITIONAL blocks', () => {
  /** 120 BPM: the bar line of measure 2 is at 4 s. The block's default doubles the BPM from there. */
  const chart = parseChart(
    [
      '#BPM 120',
      '#WAV01 bgm.wav',
      '#WAV02 default.wav',
      '#WAV03 missed.wav',
      '#00101:01',
      '#CONDITIONAL 2',
      '#WHEN MISS>=1',
      '#00211:03',
      '#DEFAULT',
      '#00203:F0',
      '#00211:02',
      '#00311:02',
      '#ENDCONDITIONAL',
    ].join('\n'),
    'bms',
  );
  const decodedPaths = (): unknown[] => collectionMocks.resolveChartAudioAsset.mock.calls.map((call) => call[2]);

  test('the fallback sounds the #DEFAULT branch, at its times, and no other', async () => {
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 10 });

    engine.focus(makePreviewTarget(chart));

    // From the first sound, at 2 s: the default's at 4 s and, a bar of 240 BPM on, 5 s.
    await vi.waitFor(() => expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0, 2, 3]));
    expect(new Set(decodedPaths())).toEqual(new Set(['bgm.wav', 'default.wav']));
  });

  test('a window sounds the #DEFAULT branch, its samples decoded once per chart', async () => {
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
    const target = makePreviewTarget(chart);

    engine.prepareWindows(target, {});
    engine.playWindow(target, { startSeconds: 4, endSeconds: 5 });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    engine.playWindow(target, { startSeconds: 5, endSeconds: 6 });
    await vi.waitFor(() => expect(sources).toHaveLength(2));

    expect(sources.map((source) => source.start.mock.calls[0]?.[0])).toEqual([0.02, 0.02]);
    expect(new Set(decodedPaths())).toEqual(new Set(['bgm.wav', 'default.wav']));
    expect(vi.mocked(audioContext.decodeAudioData)).toHaveBeenCalledTimes(2);
  });
});

describe('selectChartWindowTriggers', () => {
  const triggers = [0, 1.9999999, 2, 3.5, 4].map((seconds) => ({ seconds }) as TimedSampleTrigger);

  test('keeps the triggers starting in [start, end)', () => {
    expect(selectChartWindowTriggers(triggers, { startSeconds: 2, endSeconds: 4 }).map((t) => t.seconds)).toEqual([
      1.9999999, 2, 3.5,
    ]);
  });

  test('keeps nothing for an empty window', () => {
    expect(selectChartWindowTriggers(triggers, { startSeconds: 2, endSeconds: 2 })).toEqual([]);
  });
});

describe('selectChartWindowCarryOvers', () => {
  const trigger = (seconds: number, sampleKey: string) =>
    ({ seconds, sampleKey, event: {} }) as unknown as TimedSampleTrigger;
  const triggers = [trigger(0, 'AA'), trigger(1, 'BB'), trigger(1.5, 'AA'), trigger(2, 'CC')];

  test('keeps each slot’s last trigger before the window when a retrigger cuts the slot', () => {
    expect(
      selectChartWindowCarryOvers(triggers, { startSeconds: 2 }, true).map((t) => [t.seconds, t.sampleKey]),
    ).toEqual([
      [1, 'BB'],
      [1.5, 'AA'],
    ]);
  });

  test('cuts only the slots the predicate names monophonic', () => {
    expect(
      selectChartWindowCarryOvers(triggers, { startSeconds: 2 }, (key) => key === 'AA').map((t) => [
        t.seconds,
        t.sampleKey,
      ]),
    ).toEqual([
      [1, 'BB'],
      [1.5, 'AA'],
    ]);
    expect(
      selectChartWindowCarryOvers(triggers, { startSeconds: 2 }, (key) => key === 'BB').map((t) => [
        t.seconds,
        t.sampleKey,
      ]),
    ).toEqual([
      [0, 'AA'],
      [1, 'BB'],
      [1.5, 'AA'],
    ]);
  });

  test('cuts within a voice when a slot has several', () => {
    const voiceOf = (t: TimedSampleTrigger): string => `${t.sampleKey}/${t.seconds < 1 ? 'long' : 'short'}`;
    expect(
      selectChartWindowCarryOvers(triggers, { startSeconds: 2 }, true, voiceOf).map((t) => [t.seconds, t.sampleKey]),
    ).toEqual([
      [0, 'AA'],
      [1, 'BB'],
      [1.5, 'AA'],
    ]);
  });

  test('keeps every trigger before the window when samples overlap, but no slice that has ended', () => {
    const slice = (seconds: number, continued: boolean) =>
      ({
        ...trigger(seconds, 'DD'),
        sampleDurationSeconds: 0.5,
        event: { bmson: { c: continued } },
      }) as unknown as TimedSampleTrigger;
    // The slices of one bmson sample, a new one each half second: only the last still sounds, a continued note's.
    const slices = [slice(0.8, false), slice(1.3, true), slice(1.8, true)];
    const all = [...triggers, ...slices].sort((left, right) => left.seconds - right.seconds);
    expect(selectChartWindowCarryOvers(all, { startSeconds: 2 }, false).map((t) => t.seconds)).toEqual([
      0, 1, 1.5, 1.8,
    ]);
  });
});

describe('windowSampleNeeds', () => {
  const window = { startSeconds: 10, endSeconds: 12 };
  const tail = CHART_PREVIEW_WINDOW_FADE_OUT_SECONDS;

  test('sounds a trigger in the window from its offset to the window’s end and fade, at the play tempo', () => {
    expect(windowSampleNeeds([{ seconds: 11, sampleOffsetSeconds: 0 }], window, 1, 60)).toEqual([
      { startSeconds: 0, endSeconds: 1 + tail },
    ]);
    // At half the tempo the fade covers half as much of the sample.
    expect(windowSampleNeeds([{ seconds: 11, sampleOffsetSeconds: 0 }], window, 0.5, 60)[0]!.endSeconds).toBeCloseTo(
      1 + tail / 2,
    );
  });

  test('sounds one carried into the window from where it has got to, within its slice', () => {
    // A whole song file started at 0: the window sounds its 10th to 12th second.
    expect(windowSampleNeeds([{ seconds: 0, sampleOffsetSeconds: 0 }], window, 1, 120)).toEqual([
      { startSeconds: 10, endSeconds: 12 + tail },
    ]);
    // A bmson slice from 30 s, 11 s long: it ends before the window does.
    expect(
      windowSampleNeeds([{ seconds: 1, sampleOffsetSeconds: 30, sampleDurationSeconds: 11 }], window, 1, 120),
    ).toEqual([{ startSeconds: 39, endSeconds: 41 }]);
  });

  test('sounds as much more of a sample as an LRX note’s own rate plays, and its release after its slice', () => {
    expect(windowSampleNeeds([{ seconds: 8, sampleOffsetSeconds: 0, samplePlaybackRate: 2 }], window, 1, 60)).toEqual([
      { startSeconds: 4, endSeconds: 8 + tail * 2 },
    ]);
    expect(
      windowSampleNeeds(
        [{ seconds: 11, sampleOffsetSeconds: 0, sampleDurationSeconds: 0.5, sampleReleaseSeconds: 0.25 }],
        window,
        1,
        60,
      ),
    ).toEqual([{ startSeconds: 0, endSeconds: 0.75 }]);
  });
});

describe('resolveWindowStretchSegment', () => {
  test('stretches only the part of a long sample the window sounds, padded and snapped to tenths', () => {
    expect(
      resolveWindowStretchSegment(
        [
          { startSeconds: 10.03, endSeconds: 12.1 },
          { startSeconds: 10.5, endSeconds: 11 },
        ],
        120,
      ),
    ).toEqual({ startSeconds: 9.7, endSeconds: 12.4 });
    // Never past the sample's ends.
    expect(resolveWindowStretchSegment([{ startSeconds: 0, endSeconds: 2 }], 60)).toEqual({
      startSeconds: 0,
      endSeconds: 2.3,
    });
  });

  test('stretches the whole of a short sample, or of one the window sounds most of', () => {
    // Nothing to sound past the sample's end.
    expect(resolveWindowStretchSegment([{ startSeconds: 70, endSeconds: 70 }], 60)).toBeUndefined();
    expect(resolveWindowStretchSegment([{ startSeconds: 0, endSeconds: 0.5 }], 3)).toBeUndefined();
    expect(resolveWindowStretchSegment([{ startSeconds: 0, endSeconds: 9 }], 10)).toBeUndefined();
    expect(resolveWindowStretchSegment([], 60)).toBeUndefined();
  });
});

describe('resolveChartPreviewLevel', () => {
  test('plays at the play’s mixer headroom, scaled by #VOLWAV as a play is', () => {
    const chart = createEmptyJSON('bms');
    expect(resolveChartPreviewLevel(chart)).toBe(MIXER_HEADROOM_GAIN_LINEAR);
    chart.bms.volWAV = 80;
    expect(resolveChartPreviewLevel(chart)).toBeCloseTo(MIXER_HEADROOM_GAIN_LINEAR * 0.8);
    // Out of beatoraja's range, #VOLWAV is ignored as in a play.
    chart.bms.volWAV = 250;
    expect(resolveChartPreviewLevel(chart)).toBe(MIXER_HEADROOM_GAIN_LINEAR);
  });

  test('starts every preview source at that level', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.measures = [{ index: 0, length: 1 }];
    chart.events = [{ measure: 0, channel: '01', position: [0, 1], value: 'AA' }];
    chart.resources.wav = { AA: 'bgm.wav' };
    chart.bms.volWAV = 50;
    const { audioContext, output, sources } = makePreviewAudioMocks();
    const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0, fallbackDurationSeconds: 3 });

    engine.focus(makePreviewTarget(chart));

    await vi.waitFor(() => expect(sources).toHaveLength(1));
    const gain = vi.mocked(audioContext.createGain).mock.results[0]!.value as GainNode;
    expect(gain.gain.value).toBeCloseTo(MIXER_HEADROOM_GAIN_LINEAR * 0.5);
  });
});

describe('resolvePreviewFallbackFade', () => {
  test('fades over the window’s last seconds', () => {
    expect(resolvePreviewFallbackFade(5, 30, 3)).toEqual({ fadeStartAt: 32, endAt: 35 });
  });

  test('fades over the whole window when it is shorter than the fade, and never runs backwards', () => {
    expect(resolvePreviewFallbackFade(0, 2, 3)).toEqual({ fadeStartAt: 0, endAt: 2 });
    expect(resolvePreviewFallbackFade(1, -4, 3)).toEqual({ fadeStartAt: 1, endAt: 1 });
    expect(resolvePreviewFallbackFade(1, Number.NaN, 3)).toEqual({ fadeStartAt: 1, endAt: 1 });
  });
});

describe('findFirstAudibleOffsetSeconds', () => {
  // Mini stand-in for the parts of `AudioBuffer` the helper actually consults. Web Audio's real buffer isn't available
  // in the node test env, so we feed in a duck-typed stub.
  function makeBuffer(
    channels: Float32Array[],
    sampleRate: number,
  ): Parameters<typeof findFirstAudibleOffsetSeconds>[0] {
    return {
      numberOfChannels: channels.length,
      sampleRate,
      length: channels[0]?.length ?? 0,
      getChannelData: (channel) => channels[channel]!,
    };
  }

  test('returns 0 when the buffer starts above the silence threshold', () => {
    // No leading silence to skip — playback should begin at sample 0.
    const buffer = makeBuffer([new Float32Array([0.5, 0.5, 0.5, 0])], 44_100);
    expect(findFirstAudibleOffsetSeconds(buffer)).toBe(0);
  });

  test('returns the time of the first sample above threshold (mono)', () => {
    // 100 silent samples at 1 kHz → 0.1 s of leading silence.
    const data = new Float32Array(200);
    data[100] = 0.7;
    const buffer = makeBuffer([data], 1000);
    expect(findFirstAudibleOffsetSeconds(buffer)).toBeCloseTo(0.1);
  });

  test('treats either channel crossing threshold as audible (stereo)', () => {
    // Left silent throughout, right audible at frame 50 → trim to 50 / sampleRate. Real charts often have one-sided
    // "intro tone" hits we still want to hear.
    const left = new Float32Array(200);
    const right = new Float32Array(200);
    right[50] = 0.3;
    const buffer = makeBuffer([left, right], 1000);
    expect(findFirstAudibleOffsetSeconds(buffer)).toBeCloseTo(0.05);
  });

  test('returns 0 when the entire buffer is below threshold', () => {
    // Nothing to skip — the helper falls back to `0` so the engine still plays whatever (silent) buffer the source gave
    // it. Avoids an infinite "no audio at all" loop where we keep advancing the offset past the end.
    const data = new Float32Array(100);
    const buffer = makeBuffer([data], 1000);
    expect(findFirstAudibleOffsetSeconds(buffer)).toBe(0);
  });

  test('returns 0 for a 0-channel or 0-length buffer', () => {
    expect(findFirstAudibleOffsetSeconds(makeBuffer([], 1000))).toBe(0);
    expect(findFirstAudibleOffsetSeconds(makeBuffer([new Float32Array(0)], 1000))).toBe(0);
  });

  test('uses the supplied threshold to filter quiet noise', () => {
    // A `0.0005` peak qualifies under the default `0.0001` threshold but should be ignored at `0.001`.
    const data = new Float32Array(100);
    data[10] = 0.0005;
    data[20] = 0.5;
    const buffer = makeBuffer([data], 1000);
    expect(findFirstAudibleOffsetSeconds(buffer)).toBeCloseTo(0.01);
    expect(findFirstAudibleOffsetSeconds(buffer, 0.001)).toBeCloseTo(0.02);
  });
});

describe('exported constants', () => {
  test('LR2 focus delay defaults to 1000 ms', () => {
    // The constant ships with this default to match LR2's song-select preview wait. Lock the value so a future
    // accidental tweak surfaces in code review rather than silently changing UX feel for every player deploy.
    expect(LR2_PREVIEW_FOCUS_DELAY_MS).toBe(1000);
  });

  test('fallback preview cap defaults to 30 s', () => {
    // Same rationale as above — used for the in-place chart playback when a chart didn't ship `#PREVIEW`. 30 s gives
    // intro + first verse without scheduling thousands of triggers up-front.
    expect(DEFAULT_CHART_PREVIEW_FALLBACK_DURATION_SECONDS).toBe(30);
  });

  test('preview stop fade defaults to 250 ms', () => {
    expect(CHART_PREVIEW_STOP_FADE_OUT_SECONDS).toBe(0.25);
  });
});

test.each([true, false])('preview retries codec failure with PATH_WAV (preview file: %s)', async (filePreview) => {
  const chart = makeBMSChart(filePreview ? 'preview.wav' : undefined);
  chart.bms.pathWAV = 'audio/';
  chart.resources.wav = { '01': 'preview.wav' };
  chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];
  const candidates = [new Uint8Array([1]), new Uint8Array([2])];
  collectionMocks.resolveChartAudioAsset.mockImplementation((_source, _chartPath, _path, options) =>
    candidates.find((entry) => !options?.excludedEntries?.has(entry)),
  );
  collectionMocks.loadAssetBytes.mockImplementation(async (entry) => entry);
  const { audioContext, output, sources } = makePreviewAudioMocks();
  const decoded = makeMockAudioBuffer();
  decoded.getChannelData = () => new Float32Array([1]);
  vi.mocked(audioContext.decodeAudioData)
    .mockRejectedValueOnce(new Error('unsupported codec'))
    .mockResolvedValueOnce(decoded);
  const engine = new ChartPreviewEngine(audioContext, output, { focusDelayMs: 0 });
  engine.focus(makePreviewTarget(chart));
  await vi.waitFor(() => expect(sources).toHaveLength(1));
  expect(audioContext.decodeAudioData).toHaveBeenCalledTimes(2);
  expect(collectionMocks.resolveChartAudioAsset).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    'preview.wav',
    expect.objectContaining({ pathPrefix: 'audio/' }),
  );
  engine.dispose();
});
