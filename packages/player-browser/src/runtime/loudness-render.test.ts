import { createMIDIFileEvent, midiFileSampleKey, resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_COMPRESSOR_PARAMS } from './audio-bus.ts';
import {
  describeLoudnessMix,
  planLoudnessMix,
  planLoudnessRenderSegments,
  resolveLoudnessMixFrames,
  resolveLoudnessRenderConcurrency,
  snapshotAudioBusSettings,
  trackLoudnessRenderProgress,
  type LoudnessBusSettings,
  type LoudnessMixInput,
} from './loudness-render.ts';
import { decodedSampleKey } from './web-audio-session.ts';

const BUS: LoudnessBusSettings = {
  mode: 'split',
  engine: 'native',
  stages: { key: true, bgm: true, master: true },
  volumes: { key: 1, bgm: 1 },
  compressorParams: DEFAULT_COMPRESSOR_PARAMS,
};

/** A chart at 120 BPM: each default measure is 2 s. */
function chartOf(events: BeMusicJSON['events'], wav: Record<string, string>, measures = 4): BeMusicJSON {
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 120;
  chart.measures = Array.from({ length: measures }, (_, index) => ({ index, length: 1 }));
  chart.events = events;
  chart.resources.wav = wav;
  return chart;
}

const buffer = (duration: number) => ({ duration }) as AudioBuffer;

function inputOf(chart: BeMusicJSON, samples: Record<string, number>, overrides: Partial<LoudnessMixInput> = {}) {
  return {
    chart,
    resolved: resolveChart(chart, { inferBmsLNTypeWhenMissing: false }),
    decodedSamples: new Map(
      Object.entries(samples).map(([path, duration]) => [decodedSampleKey(path), buffer(duration)]),
    ),
    wavCmdVolumeMultipliers: new Map<string, number>(),
    playbackRate: 1,
    tempo: 1,
    bus: BUS,
    ...overrides,
  } satisfies LoudnessMixInput;
}

describe('planLoudnessMix', () => {
  it('queues BGM and keysounds in time order and ends when the last one rings out', () => {
    const chart = chartOf(
      [
        { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
        { measure: 1, channel: '11', position: [0, 1], value: 'BB' },
        { measure: 0, channel: '16', position: [1, 2], value: 'CC' },
      ],
      { AA: 'bgm.wav', BB: 'key.wav', CC: 'scratch.wav' },
    );
    const plan = planLoudnessMix(inputOf(chart, { 'bgm.wav': 2.5, 'key.wav': 0.5, 'scratch.wav': 0.1 }));
    expect(plan.sounds.map((sound) => [sound.sampleKey, sound.outputSeconds])).toEqual([
      ['AA', 0],
      ['CC', 1],
      ['BB', 2],
    ]);
    expect(plan.endSeconds).toBeCloseTo(2.5);
    expect(plan.missingSampleKeys).toEqual([]);
  });

  it('leaves invisible notes and sounds past a tempo reversal out', () => {
    const chart = chartOf(
      [
        { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
        { measure: 0, channel: '31', position: [1, 2], value: 'BB' },
        { measure: 1, channel: '08', position: [0, 1], value: 'NB' },
        { measure: 2, channel: '01', position: [0, 1], value: 'CC' },
      ],
      { AA: 'a.wav', BB: 'b.wav', CC: 'c.wav' },
    );
    chart.resources.bpm = { NB: -120 };
    const plan = planLoudnessMix(inputOf(chart, { 'a.wav': 1, 'b.wav': 1, 'c.wav': 1 }));
    expect(plan.sounds.map((sound) => sound.sampleKey)).toEqual(['AA']);
  });

  it('places sounds at the play tempo and rings samples out at their rate', () => {
    const chart = chartOf([{ measure: 1, channel: '01', position: [0, 1], value: 'AA' }], { AA: 'a.wav' });
    // Pitch mode at 2x: the chart runs twice as fast and so does the sample.
    const plan = planLoudnessMix(inputOf(chart, { 'a.wav': 3 }, { tempo: 2, playbackRate: 2 }));
    expect(plan.sounds[0]!.outputSeconds).toBe(1);
    expect(plan.endSeconds).toBeCloseTo(2.5);
  });

  it('counts the chart’s MIDI file, at the play tempo, until it rings out', () => {
    const chart = chartOf([{ measure: 1, channel: '01', position: [0, 1], value: 'AA' }], { AA: 'a.wav' });
    const midiFiles = [{ event: createMIDIFileEvent(), seconds: 0, buffer: buffer(12) }];
    const plan = planLoudnessMix(inputOf(chart, { 'a.wav': 1 }, { midiFiles, tempo: 2, playbackRate: 2 }));
    expect(plan.sounds.map((sound) => [sound.sampleKey, sound.outputSeconds])).toEqual([
      [midiFileSampleKey(), 0],
      ['AA', 1],
    ]);
    expect(plan.endSeconds).toBeCloseTo(6);
    expect(plan.missingSampleKeys).toEqual([]);
  });

  it('queues a volume change before a sample at the same time', () => {
    const chart = chartOf(
      [
        { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
        { measure: 0, channel: '97', position: [0, 1], value: '80' },
      ],
      { AA: 'a.wav' },
    );
    const plan = planLoudnessMix(inputOf(chart, { 'a.wav': 1 }));
    expect(plan.sounds.map((sound) => sound.event.channel)).toEqual(['97', '01']);
  });

  it('reports samples that did not decode', () => {
    const chart = chartOf(
      [
        { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
        { measure: 0, channel: '11', position: [0, 1], value: 'BB' },
      ],
      { AA: 'a.wav', BB: 'missing.wav' },
    );
    const plan = planLoudnessMix(inputOf(chart, { 'a.wav': 1 }));
    expect(plan.missingSampleKeys).toEqual(['BB']);
    expect(plan.endSeconds).toBe(1);
  });

  it('measures a bmson slice by its own length', () => {
    const chart = chartOf([{ measure: 0, channel: '01', position: [0, 1], value: 'AA' }], { AA: 'a.wav' });
    const input = inputOf(chart, { 'a.wav': 10 });
    const event = chart.events[0]!;
    const plan = planLoudnessMix({
      ...input,
      bmsonSlicePlayback: new Map([[event, { offsetSeconds: 2, durationSeconds: 1.5 }]]),
    });
    expect(plan.endSeconds).toBeCloseTo(1.5);
  });
});

describe('planLoudnessMix sample rate', () => {
  const rated = (duration: number, sampleRate: number) => ({ duration, sampleRate }) as AudioBuffer;
  const events: BeMusicJSON['events'] = ['AA', 'BB', 'CC'].map((value, index) => ({
    measure: 0,
    channel: '01',
    position: [index, 4] as [number, number],
    value,
  }));
  const chart = chartOf(events, { AA: 'a.wav', BB: 'b.wav', CC: 'c.wav' });

  it('renders at the rate most of its samples decoded at, so none is resampled', () => {
    const decodedSamples = new Map([
      [decodedSampleKey('a.wav'), rated(1, 44_100)],
      [decodedSampleKey('b.wav'), rated(1, 44_100)],
      [decodedSampleKey('c.wav'), rated(1, 48_000)],
    ]);
    expect(planLoudnessMix({ ...inputOf(chart, {}), decodedSamples }).sampleRate).toBe(44_100);
  });

  it('renders at 48 kHz without a decoded sample', () => {
    expect(planLoudnessMix(inputOf(chart, {})).sampleRate).toBe(48_000);
  });
});

describe('resolveLoudnessMixFrames', () => {
  it("renders frames at the plan's rate", () => {
    expect(resolveLoudnessMixFrames({ endSeconds: 1, sampleRate: 48_000 })).toBe(48_000);
    expect(resolveLoudnessMixFrames({ endSeconds: 0.4, sampleRate: 48_000 })).toBe(19_200);
    expect(resolveLoudnessMixFrames({ endSeconds: 1, sampleRate: 44_100 })).toBe(44_100);
  });

  it('rejects mixes shorter than one gating block, non-finite ones and ones over the budget', () => {
    expect(() => resolveLoudnessMixFrames({ endSeconds: 0.39, sampleRate: 48_000 })).toThrow('too short');
    expect(() => resolveLoudnessMixFrames({ endSeconds: 0, sampleRate: 48_000 })).toThrow('too short');
    expect(() => resolveLoudnessMixFrames({ endSeconds: Number.NaN, sampleRate: 48_000 })).toThrow('too short');
    expect(() => resolveLoudnessMixFrames({ endSeconds: Number.POSITIVE_INFINITY, sampleRate: 48_000 })).toThrow(
      'too short',
    );
    expect(() => resolveLoudnessMixFrames({ endSeconds: 263, sampleRate: 48_000 })).toThrow('memory budget');
    expect(resolveLoudnessMixFrames({ endSeconds: 262, sampleRate: 48_000 })).toBe(262 * 48_000);
  });
});

describe('planLoudnessRenderSegments', () => {
  const SECOND = 48_000;

  it('renders a mix shorter than two segments in one', () => {
    expect(planLoudnessRenderSegments(39 * SECOND, 4, SECOND)).toEqual([
      { renderFrom: 0, keepFrom: 0, keepTo: 39 * SECOND },
    ]);
    expect(planLoudnessRenderSegments(120 * SECOND, 1, SECOND)).toEqual([
      { renderFrom: 0, keepFrom: 0, keepTo: 120 * SECOND },
    ]);
  });

  it('splits a long mix on quantum and 100 ms boundaries, each segment rendering 2 s before what it keeps', () => {
    const frames = 100 * SECOND + 77;
    const segments = planLoudnessRenderSegments(frames, 4, SECOND);
    expect(segments).toHaveLength(4);
    expect(segments[0]).toEqual({ renderFrom: 0, keepFrom: 0, keepTo: segments[1]!.keepFrom });
    for (const [index, segment] of segments.entries()) {
      if (index > 0) {
        expect(segment.keepFrom % 128).toBe(0);
        expect(segment.keepFrom % 4_800).toBe(0);
        expect(segment.renderFrom).toBe(segment.keepFrom - 2 * SECOND);
        expect(segment.keepFrom).toBe(segments[index - 1]!.keepTo);
      }
      expect(segment.keepTo - segment.keepFrom).toBeGreaterThanOrEqual(20 * SECOND);
    }
    expect(segments.at(-1)!.keepTo).toBe(frames);
  });

  it('aligns the segments at 44.1 kHz on its quanta and 100 ms blocks', () => {
    for (const segment of planLoudnessRenderSegments(200 * 44_100, 4, 44_100)) {
      expect(segment.keepFrom % 128).toBe(0);
      expect(segment.keepFrom % 4_410).toBe(0);
    }
  });

  it('keeps every segment at 20 s or longer', () => {
    expect(planLoudnessRenderSegments(59 * SECOND, 4, SECOND)).toHaveLength(2);
    expect(planLoudnessRenderSegments(60 * SECOND, 4, SECOND)).toHaveLength(3);
  });
});

describe('resolveLoudnessRenderConcurrency', () => {
  it('leaves one core to the page and renders at most 4 segments at once', () => {
    expect(resolveLoudnessRenderConcurrency(undefined)).toBe(1);
    expect(resolveLoudnessRenderConcurrency(2)).toBe(1);
    expect(resolveLoudnessRenderConcurrency(4)).toBe(3);
    expect(resolveLoudnessRenderConcurrency(16)).toBe(4);
    expect(resolveLoudnessRenderConcurrency(Number.NaN)).toBe(1);
  });
});

describe('trackLoudnessRenderProgress', () => {
  const segments = [
    // 400 and 600 frames to render.
    { renderFrom: 0, keepFrom: 0, keepTo: 400 },
    { renderFrom: 200, keepFrom: 400, keepTo: 800 },
  ];

  it('counts each segment by its frames, its render as most of it when the segments are measured', () => {
    const seen: number[] = [];
    const progress = trackLoudnessRenderProgress(segments, true, (fraction) => seen.push(fraction));
    progress.rendered(0, 400);
    progress.rendered(1, 200);
    progress.finished(0);
    progress.finished(1);
    expect(seen.map((fraction) => Math.round(fraction * 1000) / 1000)).toEqual([0.36, 0.54, 0.58, 1]);
  });

  it('counts the render as all of it when nothing measures the segments', () => {
    const seen: number[] = [];
    const progress = trackLoudnessRenderProgress(segments, false, (fraction) => seen.push(fraction));
    progress.rendered(1, 300);
    progress.finished(0);
    expect(seen).toEqual([0.3, 0.7]);
  });

  it('reports only when the fraction grows, and ignores segments it does not know', () => {
    const seen: number[] = [];
    const progress = trackLoudnessRenderProgress(segments, false, (fraction) => seen.push(fraction));
    progress.rendered(0, 150);
    progress.rendered(0, 100);
    progress.rendered(0, 150);
    progress.rendered(5, 100);
    progress.rendered(1, 10_000);
    expect(seen).toEqual([0.15, 0.75]);
  });
});

describe('describeLoudnessMix', () => {
  const chart = chartOf(
    [
      { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
      { measure: 1, channel: '11', position: [0, 1], value: 'BB' },
    ],
    { AA: 'a.wav', BB: 'b.wav' },
  );
  const describe_ = (overrides: Partial<LoudnessMixInput> = {}) => {
    const input = inputOf(chart, { 'a.wav': 1, 'b.wav': 1 }, overrides);
    return describeLoudnessMix(input, planLoudnessMix(input));
  };

  it('is the same for the same mix', () => {
    expect(describe_()).toBe(describe_());
  });

  it('does not change with #VOLWAV, which applies to the measurement', () => {
    const louder = chartOf(chart.events, chart.resources.wav);
    louder.bms.volWAV = 150;
    const input = inputOf(louder, { 'a.wav': 1, 'b.wav': 1 });
    expect(describeLoudnessMix(input, planLoudnessMix(input))).toBe(describe_());
  });

  it('changes with what shapes the mix', () => {
    const base = describe_();
    expect(describe_({ tempo: 1.5, playbackRate: 1.5 })).not.toBe(base);
    expect(describe_({ bus: { ...BUS, mode: 'off' } })).not.toBe(base);
    expect(describe_({ bus: { ...BUS, volumes: { key: 0.5, bgm: 1 } } })).not.toBe(base);
    expect(describe_({ wavCmdVolumeMultipliers: new Map([['BB', 0.5]]) })).not.toBe(base);
  });
});

describe('snapshotAudioBusSettings', () => {
  it('reads every setting that shapes the mix', () => {
    const settings = snapshotAudioBusSettings({
      getMode: () => 'legacy',
      getEngine: () => 'low-latency',
      getStageEnabled: (stage) => stage !== 'bgm',
      getBusVolume: (channel) => (channel === 'key' ? 0.5 : 1.25),
      getCompressorParams: (compressor) => ({ ...DEFAULT_COMPRESSOR_PARAMS[compressor] }),
    });
    expect(settings).toEqual({
      mode: 'legacy',
      engine: 'low-latency',
      stages: { key: true, bgm: false, master: true },
      volumes: { key: 0.5, bgm: 1.25 },
      compressorParams: DEFAULT_COMPRESSOR_PARAMS,
    });
  });
});
