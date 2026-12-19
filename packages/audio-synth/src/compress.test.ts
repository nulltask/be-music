import { spawnSync } from 'node:child_process';
import { parseBMDSoundDefinition } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { compressSoundBankWithFFmpeg, ffmpegVorbisSampleEncoder } from './ffmpeg.ts';
import {
  compressSoundBank,
  DEFAULT_SOUND_FONT,
  loadSoundBank,
  renderBMDSound,
  soundFontVorbisFFmpegArgs,
} from './index.ts';
import { buildTestSoundFont, TEST_FONT_SAMPLE_RATE } from './test-sound-font.ts';

const hasFFmpeg = spawnSync('ffmpeg', ['-hide_banner', '-version']).status === 0;

/** The bytes of an Ogg stream header: enough for the bank to count the sample as compressed. */
function fakeVorbis(): Uint8Array {
  return new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
}

describe('compressSoundBank', () => {
  test('encodes every PCM sample with the encoder and writes an SFe bank', async () => {
    const calls: { frames: number; sampleRate: number }[] = [];
    const result = await compressSoundBank(buildTestSoundFont(), (audio, sampleRate) => {
      calls.push({ frames: audio.length, sampleRate });
      return fakeVorbis();
    });
    expect(result.encoded).toBe(2);
    expect(result.kept).toBe(0);
    expect(calls.map((call) => call.sampleRate)).toEqual([TEST_FONT_SAMPLE_RATE, TEST_FONT_SAMPLE_RATE]);
    expect(new TextDecoder().decode(result.bytes.subarray(0, 4))).toBe('RIFF');
  });

  test('does not encode a sample that is already compressed again', async () => {
    const once = await compressSoundBank(buildTestSoundFont(), () => fakeVorbis());
    let called = 0;
    const twice = await compressSoundBank(once.bytes, () => {
      called += 1;
      return fakeVorbis();
    });
    expect(called).toBe(0);
    expect(twice).toMatchObject({ encoded: 0, kept: 2 });
  });

  test('keeps a sample the encoder refuses', async () => {
    let first = true;
    const result = await compressSoundBank(buildTestSoundFont(), () => {
      const stream = first ? undefined : fakeVorbis();
      first = false;
      return stream;
    });
    expect(result).toMatchObject({ encoded: 1, kept: 1 });
  });

  test('removes what the sounds to keep do not play before encoding', async () => {
    let calls = 0;
    const result = await compressSoundBank(
      buildTestSoundFont(),
      () => {
        calls += 1;
        return fakeVorbis();
      },
      { keep: [parseBMDSoundDefinition('P0 N69 V100 G48')!] },
    );
    expect(result.trimmed).toEqual({ presets: 1, samples: 1 });
    expect(calls).toBe(1);
    expect(result).toMatchObject({ encoded: 1, kept: 0 });
  });

  test('keeps the drum kit for a drum sound', async () => {
    const result = await compressSoundBank(buildTestSoundFont(), () => undefined, {
      keep: [parseBMDSoundDefinition('D N38 V127')!],
    });
    expect(result.trimmed).toEqual({ presets: 1, samples: 1 });
    const soundBank = await loadSoundBank(result.bytes);
    expect(soundBank.presetCount).toBe(1);
    const sound = renderBMDSound(parseBMDSoundDefinition('D N38 V127')!, {
      soundBank,
      sampleRate: TEST_FONT_SAMPLE_RATE,
      bpm: 120,
    });
    expect(Math.max(...sound.left.map(Math.abs))).toBeGreaterThan(0.01);
  });

  test('keeps the preset the synthesizer falls back to for a bank the font lacks', async () => {
    const definition = parseBMDSoundDefinition('P0 B8 N69 V100 G48')!;
    const result = await compressSoundBank(buildTestSoundFont(), () => undefined, { keep: [definition] });
    expect(result.trimmed).toEqual({ presets: 1, samples: 1 });
    const options = { sampleRate: TEST_FONT_SAMPLE_RATE, bpm: 120 };
    const whole = renderBMDSound(definition, { ...options, soundBank: await loadSoundBank(buildTestSoundFont()) });
    const trimmed = renderBMDSound(definition, { ...options, soundBank: await loadSoundBank(result.bytes) });
    expect(trimmed.left).toEqual(whole.left);
    expect(trimmed.right).toEqual(whole.right);
  });

  test('keeps every preset a sound to keep plays', async () => {
    const result = await compressSoundBank(buildTestSoundFont(), () => fakeVorbis(), {
      keep: [parseBMDSoundDefinition('P0 N69')!, parseBMDSoundDefinition('D N38')!],
    });
    expect(result.trimmed).toEqual({ presets: 0, samples: 0 });
    expect(result.encoded).toBe(2);
  });

  test('leaves the bank whole when no sound to keep plays a preset', async () => {
    const result = await compressSoundBank(buildTestSoundFont(), () => fakeVorbis(), { keep: [] });
    expect(result.trimmed).toBeUndefined();
    expect(result.encoded).toBe(2);
  });

  test('rejects bytes that are not a sound bank', async () => {
    await expect(compressSoundBank(new Uint8Array(64), () => fakeVorbis())).rejects.toThrow();
  });
});

describe('soundFontVorbisFFmpegArgs', () => {
  test('reads mono float PCM at the rate and writes libvorbis at the default quality', () => {
    const args = soundFontVorbisFFmpegArgs(22050);
    expect(args.slice(args.indexOf('-ar'), args.indexOf('-ar') + 2)).toEqual(['-ar', '22050']);
    expect(args.slice(args.indexOf('-q:a'), args.indexOf('-q:a') + 2)).toEqual([
      '-q:a',
      String(DEFAULT_SOUND_FONT.vorbisQuality),
    ]);
    expect(args).toContain('libvorbis');
    expect(args.at(-1)).toBe('pipe:1');
  });

  test('takes another quality', () => {
    const args = soundFontVorbisFFmpegArgs(44100, 3);
    expect(args[args.indexOf('-q:a') + 1]).toBe('3');
  });
});

describe('ffmpegVorbisSampleEncoder', () => {
  test('keeps a sample when FFmpeg fails on it', () => {
    // Node refuses FFmpeg's arguments and exits with an error, as FFmpeg does on a rate libvorbis refuses.
    const encode = ffmpegVorbisSampleEncoder({ ffmpeg: process.execPath });
    expect(encode(new Float32Array(100), 44100)).toBeUndefined();
  });

  test('keeps a sample FFmpeg fails on before it has read all of it', () => {
    // More than a pipe holds, so writing it fails with EPIPE once the process is gone.
    const encode = ffmpegVorbisSampleEncoder({ ffmpeg: process.execPath });
    expect(encode(new Float32Array(1 << 20), 44100)).toBeUndefined();
  });

  test('throws when FFmpeg cannot be started', () => {
    const encode = ffmpegVorbisSampleEncoder({ ffmpeg: '/nonexistent/ffmpeg' });
    expect(() => encode(new Float32Array(100), 44100)).toThrow();
  });
});

describe.skipIf(!hasFFmpeg)('compressSoundBankWithFFmpeg', () => {
  test('writes a bank the synthesizer plays', async () => {
    const result = await compressSoundBankWithFFmpeg(buildTestSoundFont());
    expect(result.encoded).toBe(2);
    const soundBank = await loadSoundBank(result.bytes);
    const definition = parseBMDSoundDefinition('P0 N69 V100 G48')!;
    const sound = renderBMDSound(definition, { soundBank, sampleRate: TEST_FONT_SAMPLE_RATE, bpm: 120 });
    expect(Math.max(...sound.left.map(Math.abs))).toBeGreaterThan(0.01);
  });
});
