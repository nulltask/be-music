import { describe, expect, test } from 'vite-plus/test';
import { bmpText, wavText } from '../test-support/support.ts';
import { bmpBitsPerPixel, soundChannels, soundDurationMs } from './source-probe.ts';

const bytesOf = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));

describe('soundDurationMs', () => {
  test('reads a WAVE file from its byte rate and data size', () => {
    expect(soundDurationMs(bytesOf(wavText(100)))).toBe(100);
    expect(soundDurationMs(bytesOf(wavText(20)))).toBe(20);
  });

  test('skips the chunks before the data, and counts only the bytes that are there', () => {
    const wav = wavText(100);
    const withList = `${wav.slice(0, 36)}LIST\x03\x00\x00\x00abc\x00${wav.slice(36)}`;
    expect(soundDurationMs(bytesOf(withList))).toBe(100);
    // A data size past the end of the file, as a streaming writer leaves it.
    const open = `${wav.slice(0, 40)}\x7f\x7f\x7f\x7f${wav.slice(44)}`;
    expect(soundDurationMs(bytesOf(open))).toBe(100);
  });

  test('reads a FLAC file from its STREAMINFO', () => {
    const flac = new Uint8Array(42);
    flac.set(bytesOf('fLaC'));
    flac[7] = 34;
    // 44100 Hz (20 bits), 2 channels, 16 bits, 22050 samples (36 bits).
    flac.set([0x0a, 0xc4, 0x42, 0xf0, 0x00, 0x00, 0x56, 0x22], 18);
    expect(soundDurationMs(flac)).toBe(500);
  });

  test('is undefined for anything it cannot read', () => {
    expect(soundDurationMs(bytesOf('RIFF'))).toBeUndefined();
    expect(soundDurationMs(bytesOf('OggS' + 'x'.repeat(60)))).toBeUndefined();
    expect(soundDurationMs(bytesOf(wavText(100).replace('data', 'dat_')))).toBeUndefined();
    expect(soundDurationMs(new Uint8Array(0))).toBeUndefined();
  });
});

describe('soundChannels', () => {
  test('reads the channels of a WAVE file from its fmt chunk, after any chunk before it', () => {
    const mono = wavText(100);
    expect(soundChannels(bytesOf(mono))).toBe(1);
    const stereo = `${mono.slice(0, 22)}\x02${mono.slice(23)}`;
    expect(soundChannels(bytesOf(stereo))).toBe(2);
    expect(soundChannels(bytesOf(`${mono.slice(0, 12)}JUNK\x02\x00\x00\x00ab${mono.slice(12)}`))).toBe(1);
  });

  test('reads the channels of a FLAC file from its STREAMINFO', () => {
    const flac = new Uint8Array(42);
    flac.set(bytesOf('fLaC'));
    flac[7] = 34;
    flac.set([0x0a, 0xc4, 0x42, 0xf0, 0x00, 0x00, 0x56, 0x22], 18);
    expect(soundChannels(flac)).toBe(2);
    flac[20] = 0x40;
    expect(soundChannels(flac)).toBe(1);
  });

  test('is undefined for anything it cannot read', () => {
    expect(soundChannels(bytesOf('RIFF'))).toBeUndefined();
    expect(soundChannels(bytesOf('OggS' + 'x'.repeat(60)))).toBeUndefined();
    expect(soundChannels(bytesOf(wavText(100).replace('fmt ', 'fmx ')))).toBeUndefined();
  });
});

describe('bmpBitsPerPixel', () => {
  test('reads the depth of a BMP with a Windows header', () => {
    expect(bmpBitsPerPixel(bytesOf(bmpText(24)))).toBe(24);
    expect(bmpBitsPerPixel(bytesOf(bmpText(32)))).toBe(32);
  });

  test('is undefined for another file or an OS/2 header', () => {
    expect(bmpBitsPerPixel(bytesOf('\x89PNG' + 'x'.repeat(40)))).toBeUndefined();
    expect(bmpBitsPerPixel(bytesOf(bmpText(24).replace('\x28', '\x0c')))).toBeUndefined();
    expect(bmpBitsPerPixel(bytesOf('BM'))).toBeUndefined();
  });
});
