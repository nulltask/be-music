import { describe, expect, test } from 'vite-plus/test';
import {
  createAudioDecoder,
  encodeFloatWAV,
  type AudioDecodeContext,
  type AudioDecodeDependencies,
} from './audio-decode.ts';
import { OGG_VORBIS_PROBE } from './vorbis-probe-sound.ts';

const vorbis = (): Uint8Array => Uint8Array.from(atob(OGG_VORBIS_PROBE), (character) => character.charCodeAt(0));
const wav = new TextEncoder().encode('RIFF....WAVEfmt ....................');

interface FakeBuffer {
  from: string;
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  channels: Float32Array[];
  getChannelData(index: number): Float32Array;
}
function fakeBuffer(from: string, channels: number, length: number, sampleRate: number): FakeBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    from,
    sampleRate,
    length,
    numberOfChannels: channels,
    channels: data,
    getChannelData: (index) => data[index]!,
  };
}
function fakeContext(sampleRate: number) {
  const native: number[] = [];
  const nativeBytes: Uint8Array[] = [];
  const context = {
    sampleRate,
    decodeAudioData: async (bytes: ArrayBuffer) => {
      native.push(bytes.byteLength);
      nativeBytes.push(new Uint8Array(bytes));
      return fakeBuffer('native', 2, 100, sampleRate);
    },
    createBuffer: (channels: number, length: number, rate: number) => fakeBuffer('wasm', channels, length, rate),
  } as unknown as AudioDecodeContext;
  return { context, native, nativeBytes };
}
function dependencies(overrides: Partial<AudioDecodeDependencies> = {}) {
  const calls = { probe: 0, vorbis: 0 };
  const value: AudioDecodeDependencies = {
    nativeVorbisKeepsStart: async () => {
      calls.probe += 1;
      return false;
    },
    decodeVorbis: async () => {
      calls.vorbis += 1;
      return { channels: [Float32Array.of(0.1, 0.2, 0.3), Float32Array.of(0.4, 0.5, 0.6)], sampleRate: 44_100 };
    },
    ...overrides,
  };
  return { value, calls };
}

describe('createAudioDecoder', () => {
  test('leaves a sound that is not Ogg Vorbis to the browser without probing', async () => {
    const { value, calls } = dependencies();
    const { context, native } = fakeContext(44_100);
    const buffer = (await createAudioDecoder(value)(context, wav)) as unknown as FakeBuffer;
    expect(buffer.from).toBe('native');
    expect(native).toEqual([wav.length]);
    expect(calls).toEqual({ probe: 0, vorbis: 0 });
  });

  test('leaves Ogg Vorbis to a browser that keeps its start, asking once', async () => {
    const { value, calls } = dependencies({ nativeVorbisKeepsStart: async () => ((calls.probe += 1), true) });
    const { context, native } = fakeContext(44_100);
    const decode = createAudioDecoder(value);
    await decode(context, vorbis());
    const buffer = (await decode(context, vorbis())) as unknown as FakeBuffer;
    expect(buffer.from).toBe('native');
    expect(native).toHaveLength(2);
    expect(calls).toEqual({ probe: 1, vorbis: 0 });
  });

  test('decodes Ogg Vorbis with libvorbis where the browser cuts its start', async () => {
    const { value, calls } = dependencies();
    const { context, native } = fakeContext(44_100);
    const bytes = vorbis();
    const buffer = (await createAudioDecoder(value)(context, bytes)) as unknown as FakeBuffer;
    expect(buffer.from).toBe('wasm');
    expect(buffer.sampleRate).toBe(44_100);
    expect([...buffer.channels[0]!]).toEqual([...Float32Array.of(0.1, 0.2, 0.3)]);
    expect([...buffer.channels[1]!]).toEqual([...Float32Array.of(0.4, 0.5, 0.6)]);
    expect(native).toEqual([]);
    expect(calls).toEqual({ probe: 1, vorbis: 1 });
    // The caller's bytes are still whole.
    expect(bytes.length).toBe(3741);
  });

  test('hands a libvorbis decode at another rate to the browser as a float WAV, which resamples it', async () => {
    const { value, calls } = dependencies();
    const { context, nativeBytes } = fakeContext(48_000);
    const buffer = (await createAudioDecoder(value)(context, vorbis())) as unknown as FakeBuffer;
    expect(buffer.from).toBe('native');
    expect(buffer.sampleRate).toBe(48_000);
    expect(calls.vorbis).toBe(1);
    expect(nativeBytes).toHaveLength(1);
    expect(nativeBytes[0]).toEqual(
      new Uint8Array(encodeFloatWAV([Float32Array.of(0.1, 0.2, 0.3), Float32Array.of(0.4, 0.5, 0.6)], 44_100)),
    );
  });

  test('falls back to the browser when libvorbis refuses the stream', async () => {
    const { value } = dependencies({ decodeVorbis: async () => Promise.reject(new Error('no audio')) });
    const { context, native } = fakeContext(44_100);
    const buffer = (await createAudioDecoder(value)(context, vorbis())) as unknown as FakeBuffer;
    expect(buffer.from).toBe('native');
    expect(native).toEqual([3741]);
  });

  test('rejects when the browser cannot decode the sound either', async () => {
    const { value } = dependencies();
    const context = {
      sampleRate: 44_100,
      decodeAudioData: async () => Promise.reject(new Error('EncodingError')),
    } as unknown as AudioDecodeContext;
    await expect(createAudioDecoder(value)(context, wav)).rejects.toThrow('EncodingError');
  });
});

describe('encodeFloatWAV', () => {
  test('writes interleaved 32-bit float PCM behind a 44-byte header', () => {
    const view = new DataView(encodeFloatWAV([Float32Array.of(0.5, -1.5), Float32Array.of(0.25, 2)], 22_050));
    const ascii = (offset: number, length: number): string =>
      String.fromCharCode(...new Uint8Array(view.buffer, offset, length));
    expect(view.byteLength).toBe(44 + 16);
    expect([ascii(0, 4), ascii(8, 8), ascii(36, 4)]).toEqual(['RIFF', 'WAVEfmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(36 + 16);
    // IEEE float, 2 channels, 22.05 kHz, 8 bytes a frame, 32 bits a sample.
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true)]).toEqual([3, 2, 22_050]);
    expect([view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)]).toEqual([176_400, 8, 32]);
    expect(view.getUint32(40, true)).toBe(16);
    // Samples past full scale are kept as they are.
    expect([0, 1, 2, 3].map((index) => view.getFloat32(44 + index * 4, true))).toEqual([0.5, 0.25, -1.5, 2]);
  });

  test('writes an empty file for no audio', () => {
    expect(encodeFloatWAV([], 44_100).byteLength).toBe(44);
  });
});
