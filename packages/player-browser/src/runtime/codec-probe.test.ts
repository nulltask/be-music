import { describe, expect, test } from 'vite-plus/test';
import { canDecodeOggOpus, decodesOggVorbisFromStart } from './codec-probe.ts';
import { isOggVorbis } from './vorbis-decode.ts';

describe('canDecodeOggOpus', () => {
  test('decodes a short Ogg Opus sound to tell whether the browser can', async () => {
    const seen: Uint8Array[] = [];
    const decodes = await canDecodeOggOpus(async (bytes) => {
      seen.push(new Uint8Array(bytes));
      return 1920;
    });
    expect(decodes).toBe(true);
    // The probe is an Ogg stream that starts with an Opus header.
    expect(new TextDecoder().decode(seen[0]!.subarray(0, 4))).toBe('OggS');
    expect(new TextDecoder().decode(seen[0]!.subarray(28, 36))).toBe('OpusHead');
    expect(seen[0]!.length).toBe(213);
  });

  test('counts a rejected or empty decode, or a page without Web Audio, as no Opus', async () => {
    expect(await canDecodeOggOpus(async () => Promise.reject(new Error('EncodingError')))).toBe(false);
    expect(await canDecodeOggOpus(async () => 0)).toBe(false);
    // Node has no OfflineAudioContext, so the default decoder is absent.
    expect(await canDecodeOggOpus()).toBe(false);
  });
});

describe('decodesOggVorbisFromStart', () => {
  /** A decode whose tone starts on `onset`, as the probe's does on frame 441 when nothing is cut. */
  const startingAt = (onset: number) => async (): Promise<Float32Array> => {
    const samples = new Float32Array(1764);
    samples.fill(0.8, onset);
    return samples;
  };

  test('decodes a short Ogg Vorbis sound at its own rate', async () => {
    const seen: { bytes: Uint8Array; sampleRate: number }[] = [];
    const keeps = await decodesOggVorbisFromStart(async (bytes, sampleRate) => {
      seen.push({ bytes: new Uint8Array(bytes), sampleRate });
      return startingAt(441)();
    });
    expect(keeps).toBe(true);
    expect(seen[0]!.sampleRate).toBe(44_100);
    expect(isOggVorbis(seen[0]!.bytes)).toBe(true);
    expect(seen[0]!.bytes.length).toBe(3741);
  });

  test('tells a cut start by where the tone begins', async () => {
    // Lossy pre-echo moves the start by a few frames.
    expect(await decodesOggVorbisFromStart(startingAt(436))).toBe(true);
    // Safari 27.2 returns the probe with its tone on frame 1; a file that only loses the constant 128 frames has it
    // on frame 313.
    expect(await decodesOggVorbisFromStart(startingAt(1))).toBe(false);
    expect(await decodesOggVorbisFromStart(startingAt(313))).toBe(false);
    // Silence throughout is no start either.
    expect(await decodesOggVorbisFromStart(async () => new Float32Array(1764))).toBe(false);
  });

  test('counts a browser that decodes no Vorbis, or a page without Web Audio, as nothing to route around', async () => {
    expect(await decodesOggVorbisFromStart(async () => Promise.reject(new Error('EncodingError')))).toBe(true);
    expect(await decodesOggVorbisFromStart()).toBe(true);
  });
});
