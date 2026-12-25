// What a chart preview sounds, checked on the audio graph it builds: the select screen's fallback and a PRACTICE bar
// audition play each sound as a play does (`runtime/web-audio-session.ts`).
import { parseChart } from '@be-music/chart-parser';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import type { ResolvedChart } from '@be-music/chart-model';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { MIXER_HEADROOM_GAIN_LINEAR } from '../runtime/audio-bus.ts';
import { ChartPreviewEngine, type ChartPreviewTarget } from './preview.ts';

const collectionMocks = vi.hoisted(() => ({ loadAssetBytes: vi.fn(), resolveChartAudioAsset: vi.fn() }));
vi.mock('../collection/collection.ts', () => collectionMocks);

const synthMocks = vi.hoisted(() => ({ loadBMDSynthSamples: vi.fn() }));
vi.mock('./bmd-synthesis.ts', () => synthMocks);

vi.mock('../runtime/wav-playback.ts', async (importActual) => ({
  ...(await importActual<typeof import('../runtime/wav-playback.ts')>()),
  readNativeAudioSampleRate: vi.fn(async () => 500),
}));

vi.mock('../runtime/time-stretch.ts', () => ({
  stretchAudioBuffers: vi.fn(async (_context: unknown, buffers: readonly AudioBuffer[], rate: number) =>
    buffers.map((buffer) => makeBuffer(buffer.duration / rate)),
  ),
}));

const SAMPLE_RATE = 1_000;

function makeBuffer(seconds: number, channels = 2): AudioBuffer {
  const length = Math.round(seconds * SAMPLE_RATE);
  const data = Array.from({ length: channels }, () => new Float32Array(length).fill(1));
  return {
    duration: seconds,
    length,
    numberOfChannels: channels,
    sampleRate: SAMPLE_RATE,
    getChannelData: (channel: number) => data[channel]!,
    copyToChannel: (source: Float32Array, channel: number) => data[channel]!.set(source),
  } as unknown as AudioBuffer;
}

interface FakeNode {
  to: FakeNode[];
  gain?: { value: number };
}

interface FakeSource extends FakeNode {
  buffer: AudioBuffer | null;
  playbackRate: { value: number };
  onended: (() => void) | null;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function makeContext(): { context: AudioContext; output: AudioNode; sources: FakeSource[] } {
  const sources: FakeSource[] = [];
  const makeNode = <T extends object>(extra: T) => {
    const node = {
      to: [] as FakeNode[],
      connect: vi.fn((next: FakeNode) => node.to.push(next)),
      disconnect: vi.fn(),
      ...extra,
    };
    return node;
  };
  const makeGain = () =>
    makeNode({
      gain: {
        value: 1,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
    });
  const context = {
    currentTime: 0,
    sampleRate: SAMPLE_RATE,
    createGain: vi.fn(makeGain),
    createBuffer: (channels: number, length: number) => makeBuffer(length / SAMPLE_RATE, channels),
    createBufferSource: vi.fn(() => {
      const source = makeNode({
        buffer: null,
        playbackRate: { value: 1 },
        onended: null,
        start: vi.fn(),
        stop: vi.fn(),
      });
      sources.push(source as FakeSource);
      return source;
    }),
    decodeAudioData: vi.fn(async () => makeBuffer(1)),
  } as unknown as AudioContext;
  return { context, output: makeGain() as unknown as AudioNode, sources };
}

/** The gain a voice reaches the output at, over the mix's own level. */
function levelOf(source: FakeSource): number {
  let level = 1;
  for (let node: FakeNode | undefined = source; node !== undefined; node = node.to[0]) level *= node.gain?.value ?? 1;
  return level / MIXER_HEADROOM_GAIN_LINEAR;
}

/** When each voice starts, from the first, with where in its buffer and how much of it. */
const startsOf = (sources: readonly FakeSource[]): number[][] => {
  const first = sources[0]!.start.mock.calls[0]![0] as number;
  return sources.map((source) => {
    const [when, ...rest] = source.start.mock.calls[0] as number[];
    return [when! - first, ...rest].map((value) => Math.round(value * 1e4) / 1e4);
  });
};

function targetOf(chart: BeMusicJSON, chartPath = 'song/test.bms'): ChartPreviewTarget {
  return {
    chart: {
      id: chartPath,
      sourceId: 'source',
      sourceLabel: 'source',
      sourceKind: 'files',
      chartPath,
      directoryLabel: 'song',
      fileLabel: 'test.bms',
      title: 'test',
      totalNotes: 0,
      chart,
    },
    source: { id: 'source', kind: 'files', label: 'source', files: new Map() },
  };
}

const bms = (...lines: string[]): BeMusicJSON => parseChart(['#BPM 120', ...lines].join('\n'), 'bms');

/** The first 2 s of `chart`, as the select screen's fallback or as the bar a PRACTICE audition plays. */
async function play(kind: 'fallback' | 'bar', chart: BeMusicJSON, voices: number): Promise<FakeSource[]> {
  const { context, output, sources } = makeContext();
  const engine = new ChartPreviewEngine(context, output, { focusDelayMs: 0, fallbackDurationSeconds: 2 });
  if (kind === 'fallback') engine.focus(targetOf(chart));
  else engine.playWindow(targetOf(chart), { startSeconds: 0, endSeconds: 2 });
  await vi.waitFor(() => expect(sources).toHaveLength(voices));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sources).toHaveLength(voices);
  return sources;
}

beforeEach(() => {
  collectionMocks.loadAssetBytes.mockReset().mockResolvedValue(new Uint8Array([1]));
  collectionMocks.resolveChartAudioAsset
    .mockReset()
    .mockImplementation((_source, _chartPath, path: string, options?: { excludedEntries?: Set<unknown> }) =>
      path.startsWith('missing') || options?.excludedEntries !== undefined ? undefined : { path },
    );
  synthMocks.loadBMDSynthSamples.mockReset().mockResolvedValue(undefined);
});

describe.each(['fallback', 'bar'] as const)('a chart’s sounds in a preview (%s)', (kind) => {
  test('have the pitch and the length #WAVCMD gives their slot, one file for all of them', async () => {
    const sources = await play(
      kind,
      bms('#WAV01 a.wav', '#WAV02 a.wav', '#WAV03 a.wav', '#WAVCMD 00 01 72', '#WAVCMD 02 02 500', '#00011:010203'),
      3,
    );
    // An octave up lasts half as long; 500 half-milliseconds are 0.25 s; the third slot plays the file as it is.
    expect(sources.map((source) => source.buffer!.duration)).toEqual([0.5, 0.25, 1]);
    expect(collectionMocks.loadAssetBytes).toHaveBeenCalledTimes(1);
  });

  test('have the frequency #EXWAV gives, against the file’s own sample rate', async () => {
    const [source] = await play(kind, bms('#EXWAV01 f 1000 a.wav', '#00011:01'), 1);
    // The file is 500 Hz, which the browser resampled: at 1000 Hz it plays twice as fast.
    expect(source!.buffer!.duration).toBe(0.5);
  });

  test('have their slot’s volume and the BGM or key volume in force', async () => {
    const sources = await play(
      kind,
      bms('#WAV01 a.wav', '#WAV02 b.wav', '#WAVCMD 01 02 50', '#00097:0080', '#00001:0101', '#00011:0002'),
      3,
    );
    const levels = sources.map(levelOf).sort((left, right) => left - right);
    expect(levels[0]).toBeCloseTo(0.5, 5);
    expect(levels[1]).toBeCloseTo(0x80 / 0xff, 5);
    expect(levels[2]).toBeCloseTo(1, 5);
  });

  test('are every slice of a bmson sample, the continued notes too, each once', async () => {
    // 120 BPM: a note on each beat of the 1 s sample, the second continued, the first on two lanes.
    const chart = parseChart(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 't', artist: 'a', genre: 'g', level: 1, init_bpm: 120, resolution: 240 },
        sound_channels: [
          {
            name: 'a.wav',
            notes: [
              { x: 1, y: 0, l: 0, c: false },
              { x: 2, y: 0, l: 0, c: false },
              { x: 1, y: 240, l: 0, c: true },
            ],
          },
        ],
      }),
      'bmson',
    );
    const sources = await play(kind, chart, 2);
    // The first slice rings on for its 1 ms fade, and the second plays the sample's last half second.
    const starts = startsOf(sources);
    expect(starts[0]).toEqual([0, 0, 0.501]);
    expect(starts[1]!.slice(0, 2)).toEqual([0.5, 0.5]);
  });
});

test('a bar in the middle of a bmson sample starts with the slice that sounds there', async () => {
  const chart = parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 't', artist: 'a', genre: 'g', level: 1, init_bpm: 120, resolution: 240 },
      sound_channels: [
        {
          name: 'a.wav',
          notes: [
            { x: 0, y: 0, l: 0, c: false },
            { x: 0, y: 240, l: 0, c: true },
          ],
        },
      ],
    }),
    'bmson',
  );
  const { context, output, sources } = makeContext();
  vi.mocked(context.decodeAudioData).mockResolvedValue(makeBuffer(4));
  new ChartPreviewEngine(context, output).playWindow(targetOf(chart), { startSeconds: 1, endSeconds: 2 });
  await vi.waitFor(() => expect(sources).toHaveLength(1));
  // The first slice ended at 0.5 s; the continued one has played half a second by 1 s.
  expect(sources[0]!.start.mock.calls[0]!.slice(1)).toEqual([1]);
});

describe('a .bmd chart in a PRACTICE bar', () => {
  /** Each object sounds a 1 s synthesized buffer of its own, marked with the tempo it was made for. */
  function synthesize(): { scales: number[]; cancelled: () => boolean[] } {
    const scales: number[] = [];
    const checks: Array<() => boolean> = [];
    synthMocks.loadBMDSynthSamples.mockImplementation(
      async ({
        resolved,
        bpmScale,
        isCancelled,
      }: {
        resolved: ResolvedChart;
        bpmScale: number;
        isCancelled: () => boolean;
      }) => {
        scales.push(bpmScale);
        checks.push(isCancelled);
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (isCancelled()) return undefined;
        const byEvent = new Map<BeMusicEvent, AudioBuffer>();
        const voiceByEvent = new Map<BeMusicEvent, string>();
        for (const trigger of resolved.sampleTriggers) {
          byEvent.set(trigger.event, makeBuffer(1 / bpmScale));
          voiceByEvent.set(trigger.event, `${trigger.sampleKey}/${trigger.seconds}`);
        }
        return { byEvent, byDefinition: new Map(), voiceByEvent };
      },
    );
    return { scales, cancelled: () => checks.map((check) => check()) };
  }
  const chart = bms('#WAV01 missing P0 N60 V100', '#00011:0101');

  test('sounds its synthesized sounds, which cut each other in their voice only', async () => {
    synthesize();
    const { context, output, sources } = makeContext();
    new ChartPreviewEngine(context, output).playWindow(targetOf(chart), { startSeconds: 0, endSeconds: 2 });
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources.map((source) => source.buffer!.duration)).toEqual([1, 1]);
    // The second is in another voice: the first stops with the bar, not under the second.
    expect(sources[0]!.stop.mock.calls).toEqual(sources[1]!.stop.mock.calls);
  });

  test('has them made for the tempo when the pitch is kept, ahead of the press', async () => {
    const { scales } = synthesize();
    const { context, output, sources } = makeContext();
    const engine = new ChartPreviewEngine(context, output);
    const settings = { tempo: 2, keepPitch: true } as const;
    engine.prepareWindows(targetOf(chart), settings, [], 0);
    engine.playWindow(targetOf(chart), { startSeconds: 0, endSeconds: 2, ...settings });
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(scales).toEqual([2]);
    expect(sources.map((source) => [source.buffer!.duration, source.playbackRate.value])).toEqual([
      [0.5, 1],
      [0.5, 1],
    ]);
  });

  test('sounds a bar pressed before the tempo changed, and makes no sounds for a tempo left unplayed', async () => {
    const { cancelled } = synthesize();
    const { context, output, sources } = makeContext();
    const engine = new ChartPreviewEngine(context, output);
    engine.playWindow(targetOf(chart), { startSeconds: 0, endSeconds: 2 });
    engine.prepareWindows(targetOf(chart), { tempo: 0.5, keepPitch: true }, [], 0);
    engine.prepareWindows(targetOf(chart), { tempo: 0.6, keepPitch: true }, [], 0);
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(cancelled()).toEqual([false, true, false]);
  });

  test('tries again when the picker opens after the SoundFont failed to load', async () => {
    const { context, output, sources } = makeContext();
    const engine = new ChartPreviewEngine(context, output);
    engine.prepareWindows(targetOf(chart), {}, [], 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    engine.prepareWindows(targetOf(chart), undefined);
    synthesize();
    engine.prepareWindows(targetOf(chart), {}, [], 0);
    engine.playWindow(targetOf(chart), { startSeconds: 0, endSeconds: 2 });
    await vi.waitFor(() => expect(sources).toHaveLength(2));
  });
});

describe('a #PREVIEW file that does not play', () => {
  const chart = (lane: string, preview = 'missing.ogg') => bms(`#PREVIEW ${preview}`, '#WAV01 a.wav', `#000${lane}:01`);

  test('leaves the preview to the chart itself, and the track’s charts that sound the same keep it playing', async () => {
    const { context, output, sources } = makeContext();
    const engine = new ChartPreviewEngine(context, output, { focusDelayMs: 0 });
    engine.focus(targetOf(chart('11'), 'song/normal.bms'));
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(sources[0]!.start).toHaveBeenCalledWith(0, 0);

    engine.focus(targetOf(chart('14'), 'song/hyper.bms'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sources).toHaveLength(1);
    // Another file gets its own try.
    engine.focus(targetOf(chart('11', 'preview.ogg'), 'song/another.bms'));
    await vi.waitFor(() => expect(sources).toHaveLength(2));
  });

  test('plays, and keeps playing for the track, once it is there', async () => {
    const { context, output, sources } = makeContext();
    vi.mocked(context.decodeAudioData).mockRejectedValueOnce(new Error('unsupported'));
    const engine = new ChartPreviewEngine(context, output, { focusDelayMs: 0 });
    engine.focus(targetOf(chart('11', 'preview.ogg'), 'song/normal.bms'));
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    engine.focus(undefined);
    engine.focus(targetOf(chart('11', 'preview.ogg'), 'song/normal.bms'));
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect((sources[1] as unknown as { loop: boolean }).loop).toBe(true);
    engine.focus(targetOf(chart('14', 'preview.ogg'), 'song/hyper.bms'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sources).toHaveLength(2);
  });
});
