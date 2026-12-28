import type { BMDSoundDefinition } from '@be-music/chart-model';
import { AudioFiles, BasicSoundBank, SoundBankLoader } from 'spessasynth_core';
import { DEFAULT_SOUND_FONT } from './default-sound-font.ts';
import { trimSoundBank, type SoundBankTrim } from './trim.ts';

/**
 * Encodes one sample of a SoundFont: its mono PCM in `[-1, 1]` at its own rate, to an Ogg Vorbis stream. Returns
 * `undefined` to keep the sample as it is, as when the encoder refuses its sample rate.
 */
export type SoundBankSampleEncoder = (
  audio: Float32Array,
  sampleRate: number,
) => Uint8Array | undefined | Promise<Uint8Array | undefined>;

/** A SoundFont rewritten by {@link compressSoundBank}. */
export interface CompressedSoundBank {
  /** The SFe bank. */
  bytes: Uint8Array;
  /**
   * What was removed for `CompressSoundBankOptions.keep`; absent when nothing was asked to be kept, or when the bank
   * had to stay whole.
   */
  trimmed?: SoundBankTrim;
  /** The samples the encoder compressed. */
  encoded: number;
  /** The samples left as they were: already compressed, empty, or refused by the encoder. */
  kept: number;
}

export interface CompressSoundBankOptions {
  /**
   * The sounds the bank has to keep playing. When given, the presets, zones and samples none of them plays are removed
   * first (`trimSoundBank`), so only what they need is encoded and written. The bank stays whole when trimming would
   * change a preset one of them selects.
   */
  keep?: readonly BMDSoundDefinition[];
}

/**
 * Rewrites a SoundFont (SF2, SF3, SFe or DLS) as an SFe bank whose samples are the streams `encodeSample` makes, the
 * way Be-Music builds its default font (docs/adr/0057-bmd-synthesis.md). A sample that is already compressed (an SF3
 * or SFe font's Vorbis stream) is not encoded again, nor is one without a rate or of fewer than two frames. Everything
 * else the bank holds, its INFO chunk included, is written as it was read, but for what `options.keep` lets go.
 * Rejects when the bytes are not a sound bank.
 */
export async function compressSoundBank(
  bytes: Uint8Array,
  encodeSample: SoundBankSampleEncoder,
  options: CompressSoundBankOptions = {},
): Promise<CompressedSoundBank> {
  await BasicSoundBank.ready;
  let bank = loadBank(bytes);
  let trimmed: SoundBankTrim | undefined;
  if (options.keep !== undefined) {
    trimmed = trimSoundBank(bank, options.keep);
    // A refused trim may have changed the bank: start again from the bytes.
    if (trimmed === undefined) bank = loadBank(bytes);
  }
  let encoded = 0;
  let kept = 0;
  for (const sample of bank.samples) {
    const raw = sample.getRawData();
    if (sample.sampleRate === 0 || sample.sampleLength < 2 || (raw !== undefined && AudioFiles.isCompressed(raw))) {
      kept += 1;
      continue;
    }
    const stream = await encodeSample(sample.getAudioData(), sample.sampleRate);
    if (stream === undefined || stream.length === 0) {
      kept += 1;
      continue;
    }
    sample.setRawData(stream, sample.sampleLength);
    encoded += 1;
  }
  return { bytes: new Uint8Array(bank.writeSFe()), ...(trimmed === undefined ? {} : { trimmed }), encoded, kept };
}

function loadBank(bytes: Uint8Array): BasicSoundBank {
  // The loader keeps views into the buffer, so it gets a copy the caller cannot change.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return SoundBankLoader.fromArrayBuffer(buffer);
}

/**
 * The FFmpeg arguments that encode one sample for {@link compressSoundBank}: mono 32-bit float PCM at `sampleRate` on
 * standard input, Ogg Vorbis from libvorbis at `quality` on standard output, without metadata and bit-exact, so the
 * stream depends only on the samples, the quality and the FFmpeg build.
 */
export function soundFontVorbisFFmpegArgs(
  sampleRate: number,
  quality: number = DEFAULT_SOUND_FONT.vorbisQuality,
): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'f32le',
    '-ar',
    String(sampleRate),
    '-ac',
    '1',
    '-i',
    'pipe:0',
    '-c:a',
    'libvorbis',
    '-q:a',
    String(quality),
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    '-f',
    'ogg',
    'pipe:1',
  ];
}
