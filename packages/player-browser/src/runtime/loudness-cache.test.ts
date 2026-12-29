import { createMIDIFileEvent, resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_COMPRESSOR_PARAMS } from './audio-bus.ts';
import {
  configureLoudnessMeasurementStore,
  createLoudnessCacheRecord,
  createMemoryLoudnessMeasurementStore,
  digestAudioBuffer,
  isValidLoudnessCacheRecord,
  loudnessMeasurementStore,
  resolveLoudnessCacheIdentity,
} from './loudness-cache.ts';
import { planLoudnessMix, type LoudnessMixInput } from './loudness-render.ts';
import { decodedSampleKey } from './web-audio-session.ts';

/** A stand-in `AudioBuffer` holding `samples` in every channel. */
function pcmBuffer(samples: number[], channels = 2, sampleRate = 44_100): AudioBuffer {
  const data = Array.from({ length: channels }, () => Float32Array.from(samples));
  return {
    numberOfChannels: channels,
    sampleRate,
    length: samples.length,
    duration: samples.length / sampleRate,
    getChannelData: (channel: number) => data[channel]!,
  } as unknown as AudioBuffer;
}

function chart(): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.measures = [{ index: 0, length: 1 }];
  json.events = [
    { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
    { measure: 0, channel: '11', position: [1, 2], value: 'BB' },
  ];
  json.resources.wav = { AA: 'bgm.wav', BB: 'key.wav' };
  return json;
}

function inputOf(samples: Record<string, AudioBuffer>, overrides: Partial<LoudnessMixInput> = {}): LoudnessMixInput {
  const json = overrides.chart ?? chart();
  return {
    chart: json,
    resolved: resolveChart(json, { inferBmsLNTypeWhenMissing: false }),
    decodedSamples: new Map(Object.entries(samples).map(([path, buffer]) => [decodedSampleKey(path), buffer])),
    wavCmdVolumeMultipliers: new Map(),
    playbackRate: 1,
    tempo: 1,
    bus: {
      mode: 'split',
      engine: 'native',
      stages: { key: true, bgm: true, master: true },
      volumes: { key: 1, bgm: 1 },
      compressorParams: DEFAULT_COMPRESSOR_PARAMS,
    },
    ...overrides,
  };
}

async function identityOf(input: LoudnessMixInput, analyzer = 'bs1770-js-v0') {
  return resolveLoudnessCacheIdentity(input, planLoudnessMix(input), analyzer);
}

describe('resolveLoudnessCacheIdentity', () => {
  const bgm = pcmBuffer([0.1, 0.2, 0.3]);
  const key = pcmBuffer([0.5, -0.5]);

  it('is the same for the same mix and samples, even from other buffers', async () => {
    const first = await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': key }));
    const second = await identityOf(
      inputOf({ 'bgm.wav': pcmBuffer([0.1, 0.2, 0.3]), 'key.wav': pcmBuffer([0.5, -0.5]) }),
    );
    expect(second).toEqual(first);
    expect(first.key).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when a sample changes, even under the same name', async () => {
    const first = await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': key }));
    const changed = await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': pcmBuffer([0.5, -0.25]) }));
    expect(changed.key).not.toBe(first.key);
    expect(changed.chartHash).toBe(first.chartHash);
    expect(changed.audioAssetsHash).not.toBe(first.audioAssetsHash);
  });

  it('changes once a sample that was missing decodes, so the chart measures again', async () => {
    const without = await identityOf(inputOf({ 'bgm.wav': bgm }));
    const decoded = await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': key }));
    expect(without.key).not.toBe(decoded.key);
    expect(without.chartHash).toBe(decoded.chartHash);
    expect(without.audioAssetsHash).not.toBe(decoded.audioAssetsHash);
  });

  it('changes when a slot plays another file with the same contents', async () => {
    const first = await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': key }));
    const json = chart();
    json.resources.wav = { AA: 'bgm.wav', BB: 'other.wav' };
    const renamed = await identityOf(inputOf({ 'bgm.wav': bgm, 'other.wav': key }, { chart: json }));
    expect(renamed.key).not.toBe(first.key);
  });

  it('changes with the chart’s MIDI file: added, or rendered with another font', async () => {
    const samples = { 'bgm.wav': bgm, 'key.wav': key };
    const withMIDI = (pcm: number[]) =>
      identityOf(
        inputOf(samples, { midiFiles: [{ event: createMIDIFileEvent(), seconds: 0, buffer: pcmBuffer(pcm) }] }),
      );
    const without = await identityOf(inputOf(samples));
    const first = await withMIDI([0.1, 0.3]);
    expect(first.key).not.toBe(without.key);
    expect((await withMIDI([0.1, 0.3])).key).toBe(first.key);
    expect((await withMIDI([0.1, 0.4])).key).not.toBe(first.key);
  });

  it('changes with the analyzer and with the chart', async () => {
    const input = inputOf({ 'bgm.wav': bgm, 'key.wav': key });
    const first = await identityOf(input);
    expect((await identityOf(input, 'bs1770-js-v2')).key).not.toBe(first.key);
    const json = chart();
    json.events[1] = { ...json.events[1]!, position: [3, 4] };
    expect((await identityOf(inputOf({ 'bgm.wav': bgm, 'key.wav': key }, { chart: json }))).key).not.toBe(first.key);
  });

  it('ignores the master volume and the policy: they are not part of the mix', async () => {
    // The key has no input for either; the same mix keys the same whatever the player's volume or target.
    const input = inputOf({ 'bgm.wav': bgm, 'key.wav': key });
    expect((await identityOf(input)).key).toBe((await identityOf({ ...input })).key);
  });
});

describe('digestAudioBuffer', () => {
  it('hashes every channel, the rate and the length', async () => {
    const stereo = await digestAudioBuffer(pcmBuffer([0.1, 0.2]));
    expect(await digestAudioBuffer(pcmBuffer([0.1, 0.2], 1))).not.toBe(stereo);
    expect(await digestAudioBuffer(pcmBuffer([0.1, 0.2], 2, 48_000))).not.toBe(stereo);
    expect(await digestAudioBuffer(pcmBuffer([0.1, 0.2, 0]))).not.toBe(stereo);
  });

  it('hashes a buffer once', async () => {
    const buffer = pcmBuffer([0.1]);
    expect(digestAudioBuffer(buffer)).toBe(digestAudioBuffer(buffer));
  });
});

describe('isValidLoudnessCacheRecord', () => {
  const identity = { key: 'k', analyzerVersion: 'a', chartHash: 'c', audioAssetsHash: 's', sampleRate: 48_000 };
  const record = createLoudnessCacheRecord(identity, { integratedLufs: -12, truePeakDbtp: -1 }, 120, 1_000);

  it('accepts a record written for the same mix', () => {
    expect(isValidLoudnessCacheRecord(record, identity)).toBe(true);
    expect(record).toMatchObject({ schemaVersion: 0, sampleRate: 48_000, channels: 2, durationSeconds: 120 });
  });

  it.each([
    ['another schema', { ...record, schemaVersion: 1 }],
    ['another meter', { ...record, analyzerVersion: 'b' }],
    ['another mix version', { ...record, mixVersion: 'web-audio-mix-v1' }],
    ['another chart', { ...record, chartHash: 'x' }],
    ['other samples', { ...record, audioAssetsHash: 'x' }],
    ['another rate', { ...record, sampleRate: 44_100 }],
    ['a non-finite loudness', { ...record, integratedLufs: Number.NEGATIVE_INFINITY }],
    ['a string peak', { ...record, truePeakDbtp: '-1' }],
    ['nothing', undefined],
    ['a string', 'record'],
  ])('rejects %s', (_name, value) => {
    expect(isValidLoudnessCacheRecord(value, identity)).toBe(false);
  });
});

describe('configureLoudnessMeasurementStore', () => {
  it('uses the configured store and goes back to one for the page', async () => {
    const store = createMemoryLoudnessMeasurementStore();
    configureLoudnessMeasurementStore(store);
    expect(loudnessMeasurementStore()).toBe(store);
    configureLoudnessMeasurementStore(undefined);
    expect(loudnessMeasurementStore()).not.toBe(store);
    expect(await loudnessMeasurementStore().get('anything')).toBeUndefined();
  });
});
