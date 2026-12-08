import { describe, expect, test } from 'vite-plus/test';
import { canDecodeOggOpus } from './codec-probe.ts';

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
