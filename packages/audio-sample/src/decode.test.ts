import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vite-plus/test';
import { decodeAudioSample, resampleLinear } from './decode.ts';

describe('decodeAudioSample', () => {
  test('accepts Uint8Array WAV bytes without requiring Node Buffer helpers', async () => {
    // Stereo PCM16 at 8 kHz, two frames.
    const encoded = new Uint8Array(
      Buffer.from(
        '524946462c00000057415645666d74201000000001000200401f0000007d0000040010006461746108000000ff7f00c000800040',
        'hex',
      ),
    );

    const decoded = await decodeAudioSample(encoded, 'fixture.wav');

    expect(decoded.sampleRate).toBe(8000);
    expect(decoded.left).toHaveLength(2);
    expect(decoded.right).toHaveLength(2);
    expect(decoded.left[0]).toBeCloseTo(32767 / 32768);
    expect(decoded.left[1]).toBe(-1);
    expect(decoded.right![0]).toBe(-0.5);
    expect(decoded.right![1]).toBe(0.5);
  });
});

function wave(encoding: number, bits: number, data: number[], padChunk = false): Uint8Array {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(encoding);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(8000, 4);
  fmt.writeUInt32LE((8000 * bits) / 8, 8);
  fmt.writeUInt16LE(bits / 8, 12);
  fmt.writeUInt16LE(bits, 14);
  // An odd-length ancillary chunk is padded and the pad byte is excluded from its declared size.
  function chunk(name: string, bytes: Uint8Array): Buffer {
    const header = Buffer.alloc(8);
    header.write(name);
    header.writeUInt32LE(bytes.length, 4);
    return Buffer.concat([header, bytes, Buffer.alloc(bytes.length % 2)]);
  }
  const body = Buffer.concat([
    Buffer.from('WAVE'),
    chunk('fmt ', fmt),
    ...(padChunk ? [chunk('JUNK', Uint8Array.of(99))] : []),
    chunk('data', Uint8Array.from(data)),
  ]);
  return chunk('RIFF', body);
}

test('skips padded RIFF chunks and decodes unsigned PCM8 around its midpoint', async () => {
  const bytes = wave(1, 8, [0, 64, 128, 192, 255], true);
  const encoded = Uint8Array.of(222, ...bytes, 222).subarray(1, bytes.length + 1);
  const result = await decodeAudioSample(encoded, 'wrong-extension.ogg');
  expect(result.sampleRate).toBe(8000);
  expect(result.left).toEqual(Float32Array.of(-1, -0.5, 0, 0.5, 0.9921875));
  expect(result.right).toBeUndefined();
});

test.each([
  { encoding: 1, bits: 24, bytes: [0, 0, 0x80, 0, 0, 0x40], samples: [-1, 0.5] },
  { encoding: 1, bits: 32, bytes: [0, 0, 0, 0xc0, 0, 0, 0, 0x40], samples: [-0.5, 0.5] },
  { encoding: 3, bits: 32, bytes: [0, 0, 0xc0, 0xbf, 0, 0, 0x80, 0x3e, 0, 0, 0xc0, 0x3f], samples: [-1, 0.25, 1] },
])('decodes WAV format $encoding at $bits bits', async ({ encoding, bits, bytes, samples }) => {
  const result = await decodeAudioSample(wave(encoding, bits, bytes));
  expect([...result.left]).toEqual(samples);
});

test('reports a recognized unsupported encoding and an incomplete WAV without falling through to other decoders', async () => {
  await expect(decodeAudioSample(wave(6, 8, [128]))).rejects.toThrow('Unsupported WAV encoding format: 6');
  await expect(decodeAudioSample(wave(1, 8, []))).rejects.toThrow('Missing fmt/data chunks');
});

/** The WAV of `wave` with a 40-byte `WAVE_FORMAT_EXTENSIBLE` chunk that names `subFormat`. */
function extensibleWave(subFormat: string, bits: number, data: number[]): Uint8Array {
  const plain = Buffer.from(wave(0xfffe, bits, data));
  const extension = Buffer.alloc(24);
  extension.writeUInt16LE(22);
  extension.writeUInt16LE(bits, 2);
  extension.write(subFormat, 8, 'hex');
  plain.writeUInt32LE(40, 16);
  return Buffer.concat([plain.subarray(0, 36), extension, plain.subarray(36)]);
}

/** The first two bytes are the format code; the rest is what every GUID of one shares. */
const subFormatOf = (code: number): string => `0${code}0000000000100080` + '0000aa00389b71';

test.each([
  { name: '24-bit PCM', subFormat: subFormatOf(1), bits: 24, bytes: [0, 0, 0x80, 0, 0, 0x40], samples: [-1, 0.5] },
  { name: '32-bit float', subFormat: subFormatOf(3), bits: 32, bytes: [0, 0, 0x80, 0x3e], samples: [0.25] },
])('decodes $name in WAVE_FORMAT_EXTENSIBLE', async ({ subFormat, bits, bytes, samples }) => {
  const result = await decodeAudioSample(extensibleWave(subFormat, bits, bytes));
  expect([...result.left]).toEqual(samples);
});

test.each([
  { name: 'an unsupported format', subFormat: subFormatOf(6), code: 6 },
  { name: 'a GUID that is no format code', subFormat: '0100000000001000800000aa00389b72', code: 65534 },
])('refuses WAVE_FORMAT_EXTENSIBLE with $name', async ({ subFormat, code }) => {
  await expect(decodeAudioSample(extensibleWave(subFormat, 8, [128]))).rejects.toThrow(
    `Unsupported WAV encoding format: ${code}`,
  );
});

test('refuses WAVE_FORMAT_EXTENSIBLE without its extension', async () => {
  await expect(decodeAudioSample(wave(0xfffe, 8, [128]))).rejects.toThrow('Unsupported WAV encoding format: 65534');
});

test.each([
  { name: 'a file cut short', declared: 1000 },
  { name: 'a streamed file, whose size was not known', declared: 0xffffffff },
])('decodes the samples there are in $name', async ({ declared }) => {
  // PCM16 that ends in the middle of its third sample.
  const bytes = Buffer.from(wave(1, 16, [0, 0x40, 0, 0xc0, 0]));
  bytes.writeUInt32LE(declared, 40);
  const result = await decodeAudioSample(bytes.subarray(0, 49));
  expect([...result.left]).toEqual([0.5, -0.5]);
});

test.each([
  ['mp3', 44100],
  ['ogg', 44100],
  ['opus', 48000],
] as const)('sniffs %s and preserves both channels of the 0.3 s fixture tone', async (format, sampleRate) => {
  const bytes = await readFile(new URL(`../../../test/fixtures/render-codec-test.${format}`, import.meta.url));
  const audio = await decodeAudioSample(bytes, 'sample.wav');
  expect(audio.sampleRate).toBe(sampleRate);
  expect(audio.right?.length).toBe(audio.left.length);
  expect(audio.left.length / sampleRate).toBeGreaterThan(0.29);
  expect(audio.left.length / sampleRate).toBeLessThan(0.31);
  // Ignore codec priming at the edges. Both channels carry the recorded ~875 Hz tone at ~0.09 full scale.
  for (const channel of [audio.left, audio.right!]) {
    const middle = channel.slice(Math.round(sampleRate * 0.05), Math.round(sampleRate * 0.25));
    const rises = middle.filter((value, index) => index > 0 && middle[index - 1]! < 0 && value >= 0).length;
    expect(rises).toBeGreaterThanOrEqual(173);
    expect(rises).toBeLessThanOrEqual(177);
    expect(Math.max(...middle)).toBeCloseTo(0.09, 2);
  }
});

test('interpolates between samples and repeats the final frame at the end of a 2× upsample', () => {
  expect(resampleLinear(Float32Array.of(-1, 1, -0.5), 8000, 16000)).toEqual(
    Float32Array.of(-1, 0, 1, 0.25, -0.5, -0.5),
  );
});

test('a sound without a single frame stays empty at any output rate', async () => {
  expect(resampleLinear(new Float32Array(0), 44100, 48000)).toHaveLength(0);
  // PCM16 cut in the middle of its only frame.
  const audio = await decodeAudioSample(wave(1, 16, [0]), 'cut.wav');
  expect(resampleLinear(audio.left, audio.sampleRate, 48000)).toHaveLength(0);
});

test('propagates cancellation before opening the audio decoder', async () => {
  const reason = new DOMException('chart changed', 'AbortError');
  const signal = AbortSignal.abort(reason);
  await expect(decodeAudioSample(wave(1, 8, [64]), 'sample.wav', signal)).rejects.toMatchObject({ name: 'AbortError' });
});

test.each(['kick.wav', 'kick.ogg', 'kick.opus', 'kick.mp3', 'kick.m4a'])(
  'refuses %s when it holds no sound, instead of decoding it to silence',
  async (name) => {
    await expect(decodeAudioSample(new TextEncoder().encode('not a sound'), name)).rejects.toThrow();
  },
);
