import { spawnSync } from 'node:child_process';
import { compressSoundBankWithFFmpeg } from '@be-music/audio-synth/ffmpeg';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { buildTestSoundFont } from '../../../audio-synth/src/test-sound-font.ts';
import type { BrowserAssetSource } from '../collection/types.ts';
import { loadBMDSynthSamples, resetBMDSynthesisCaches } from './bmd-synthesis.ts';

interface FakeBuffer {
  length: number;
  sampleRate: number;
  duration: number;
  channels: Float32Array[];
}

function fakeAudioContext(sampleRate = 22050): Pick<BaseAudioContext, 'createBuffer' | 'sampleRate'> {
  return {
    sampleRate,
    createBuffer: (channels: number, length: number, rate: number) => {
      const buffer: FakeBuffer & { copyToChannel(source: Float32Array, channel: number): void } = {
        length,
        sampleRate: rate,
        duration: length / rate,
        channels: Array.from({ length: channels }, () => new Float32Array(length)),
        copyToChannel(source, channel) {
          this.channels[channel]!.set(source);
        },
      };
      return buffer as unknown as AudioBuffer;
    },
  };
}

function chart(soundFont?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.bmd = true;
  if (soundFont !== undefined) json.bms.soundFont = soundFont;
  json.resources.wav = { '01': 'P0 N69 V100 G48', '02': 'D N38 V127', '03': 'hand.ogg' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 4], value: '01' },
    { measure: 0, channel: '12', position: [1, 4], value: '02' },
    { measure: 0, channel: '13', position: [2, 4], value: '03' },
    { measure: 0, channel: '11', position: [3, 4], value: '01' },
  ];
  return json;
}

function source(files: Record<string, Uint8Array> = {}): BrowserAssetSource {
  return {
    id: 'test',
    kind: 'folder',
    label: 'test',
    files: new Map(Object.entries(files)),
  } as unknown as BrowserAssetSource;
}

const seconds = (buffer: AudioBuffer | undefined): number => (buffer as unknown as FakeBuffer).duration;

beforeEach(() => {
  resetBMDSynthesisCaches();
});

describe('loadBMDSynthSamples', () => {
  test('renders each definition once with the default font and maps every object to its buffer', async () => {
    const json = chart();
    const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
    const samples = (await loadBMDSynthSamples({
      audioContext: fakeAudioContext(),
      resolved: resolveChart(json),
      source: source(),
      chartPath: 'track/chart.bmd',
      fetchDefaultSoundFont,
    }))!;
    expect(fetchDefaultSoundFont).toHaveBeenCalledTimes(1);
    expect(samples.byEvent.size).toBe(3);
    expect(samples.byEvent.get(json.events[0]!)).toBe(samples.byEvent.get(json.events[3]!));
    expect(samples.byEvent.has(json.events[2]!)).toBe(false);
    // A quarter note at 120 BPM is half a second, and the release follows it.
    expect(seconds(samples.byEvent.get(json.events[0]!))).toBeGreaterThan(0.5);
    expect(seconds(samples.byEvent.get(json.events[0]!))).toBeLessThan(0.7);
    expect([...samples.byDefinition.keys()]).toEqual(['P0 N69 V100 G48', 'D N38 V127']);
    expect(samples.byDefinition.get('D N38 V127')).toBe(samples.byEvent.get(json.events[1]!));
  });

  test('is undefined for a chart without synthesizer sounds and loads nothing for it', async () => {
    const json = chart();
    delete json.bms.bmd;
    const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
    expect(
      await loadBMDSynthSamples({
        audioContext: fakeAudioContext(),
        resolved: resolveChart(json),
        source: source(),
        chartPath: 'chart.bms',
        fetchDefaultSoundFont,
      }),
    ).toBeUndefined();
    expect(fetchDefaultSoundFont).not.toHaveBeenCalled();
  });

  test('uses the chart’s #SOUNDFONT from its folder in place of the default', async () => {
    const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
    const samples = await loadBMDSynthSamples({
      audioContext: fakeAudioContext(),
      resolved: resolveChart(chart('own.sf2')),
      source: source({ 'track/own.sf2': buildTestSoundFont() }),
      chartPath: 'track/chart.bmd',
      fetchDefaultSoundFont,
    });
    expect(samples?.byEvent.size).toBe(3);
    expect(fetchDefaultSoundFont).not.toHaveBeenCalled();
  });

  // The Registry delivers a chart's font compressed the way the default one is: an SFe bank of Ogg Vorbis samples.
  test.skipIf(spawnSync('ffmpeg', ['-version']).status !== 0)(
    'plays the chart’s font as the Registry delivers it, compressed',
    async () => {
      const compressed = await compressSoundBankWithFFmpeg(buildTestSoundFont());
      const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
      const samples = await loadBMDSynthSamples({
        audioContext: fakeAudioContext(),
        resolved: resolveChart(chart('own.sf2')),
        source: source({ 'track/own.sf2': compressed.bytes }),
        chartPath: 'track/chart.bmd',
        fetchDefaultSoundFont,
      });
      expect(fetchDefaultSoundFont).not.toHaveBeenCalled();
      const [buffer] = [...samples!.byDefinition.values()];
      const peak = Math.max(...(buffer as unknown as FakeBuffer).channels[0]!.map(Math.abs));
      expect(peak).toBeGreaterThan(0.01);
    },
  );

  test('falls back to the default when the chart’s font is missing or unreadable', async () => {
    const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
    const folders: Record<string, Uint8Array>[] = [{}, { 'track/own.sf2': new Uint8Array([1, 2, 3]) }];
    for (const files of folders) {
      resetBMDSynthesisCaches();
      const samples = await loadBMDSynthSamples({
        audioContext: fakeAudioContext(),
        resolved: resolveChart(chart('own.sf2')),
        source: source(files),
        chartPath: 'track/chart.bmd',
        fetchDefaultSoundFont,
      });
      expect(samples?.byEvent.size).toBe(3);
    }
    expect(fetchDefaultSoundFont).toHaveBeenCalledTimes(2);
  });

  test('stays silent when no font loads, and tries the default again on the next play', async () => {
    const options = {
      audioContext: fakeAudioContext(),
      resolved: resolveChart(chart()),
      source: source(),
      chartPath: 'chart.bmd',
    };
    const failing = vi.fn(async (): Promise<Uint8Array> => {
      throw new Error('offline');
    });
    expect(await loadBMDSynthSamples({ ...options, fetchDefaultSoundFont: failing })).toBeUndefined();
    const working = vi.fn(async () => buildTestSoundFont());
    expect((await loadBMDSynthSamples({ ...options, fetchDefaultSoundFont: working }))?.byEvent.size).toBe(3);
  });

  test('renders a NONSTOP stage’s sounds with its own font, and at its own tempo when the pitch is kept', async () => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 150;
    json.idBase = 62;
    json.resources.wav = { '01': 'P0 N69 V100 G48', '02': 'P0 N69 V100 G48' };
    const sound = { definition: 'P0 N69 V100 G48', bpm: 120, gateMs: 500 };
    (json.prepared ??= {}).wavSynthesis = {
      '01': { ...sound, voice: '0:01@500ms', soundFont: 's0/own.sf2' },
      '02': { ...sound, voice: '1:01@500ms', rate: 2 },
    };
    json.events = [
      { measure: 0, channel: '11', position: [0, 4], value: '01' },
      { measure: 0, channel: '12', position: [1, 4], value: '02' },
    ];
    const fetchDefaultSoundFont = vi.fn(async () => buildTestSoundFont());
    const load = (keepPitch: boolean) =>
      loadBMDSynthSamples({
        audioContext: fakeAudioContext(),
        resolved: resolveChart(json),
        source: source({ 's0/own.sf2': buildTestSoundFont() }),
        chartPath: 'nonstop.bms',
        keepPitch,
        fetchDefaultSoundFont,
      });
    const lengths = (samples: Awaited<ReturnType<typeof load>>) =>
      json.events.map((event) => seconds(samples!.byEvent.get(event)));
    const [first, second] = lengths(await load(false));
    expect(first).toBeCloseTo(second!, 5);
    // One font of its own, one the default: neither stands in for the other.
    expect(fetchDefaultSoundFont).toHaveBeenCalledTimes(1);
    const [kept, halved] = lengths(await load(true));
    expect(kept).toBeCloseTo(first!, 5);
    expect(first! - halved!).toBeCloseTo(0.25, 2);
  });

  test('renders a gate at the scaled BPM and keeps a one-shot as it is', async () => {
    const json = chart();
    const options = {
      audioContext: fakeAudioContext(),
      source: source(),
      chartPath: 'chart.bmd',
      fetchDefaultSoundFont: async () => buildTestSoundFont(),
    };
    const plain = (await loadBMDSynthSamples({ ...options, resolved: resolveChart(json) }))!;
    const doubled = (await loadBMDSynthSamples({ ...options, resolved: resolveChart(json), bpmScale: 2 }))!;
    const gate = seconds(plain.byDefinition.get('P0 N69 V100 G48'));
    expect(gate - seconds(doubled.byDefinition.get('P0 N69 V100 G48'))).toBeCloseTo(0.25, 2);
    // The drum hit has no tick in it: the same buffer serves both plays.
    expect(doubled.byDefinition.get('D N38 V127')).toBe(plain.byDefinition.get('D N38 V127'));
  });

  test('reuses the buffers of the chart rendered last and reports progress', async () => {
    const json = chart();
    const options = {
      audioContext: fakeAudioContext(),
      source: source(),
      chartPath: 'chart.bmd',
      fetchDefaultSoundFont: async () => buildTestSoundFont(),
    };
    const progress: number[] = [];
    const first = (await loadBMDSynthSamples({
      ...options,
      resolved: resolveChart(json),
      onProgress: (fraction) => progress.push(fraction),
    }))!;
    const second = (await loadBMDSynthSamples({ ...options, resolved: resolveChart(json) }))!;
    expect(progress).toEqual([0.5, 1]);
    expect(second.byDefinition.get('D N38 V127')).toBe(first.byDefinition.get('D N38 V127'));
  });

  test('stops when the play is abandoned', async () => {
    expect(
      await loadBMDSynthSamples({
        audioContext: fakeAudioContext(),
        resolved: resolveChart(chart()),
        source: source(),
        chartPath: 'chart.bmd',
        fetchDefaultSoundFont: async () => buildTestSoundFont(),
        isCancelled: () => true,
      }),
    ).toBeUndefined();
  });
});
