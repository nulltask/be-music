// Node only: compresses a SoundFont's samples with an FFmpeg process each (`@be-music/audio-synth/ffmpeg`). The
// default font's build (`scripts/build-soundfont.ts`) and the Registry's conversion Container both go through here,
// so a font uploaded to the Registry is compressed the way the default one is.

import { spawnSync } from 'node:child_process';
import {
  compressSoundBank,
  soundFontVorbisFFmpegArgs,
  type CompressedSoundBank,
  type CompressSoundBankOptions,
  type SoundBankSampleEncoder,
} from './compress.ts';
import { DEFAULT_SOUND_FONT } from './default-sound-font.ts';

export interface FFmpegSoundBankOptions extends CompressSoundBankOptions {
  /** The FFmpeg executable; `ffmpeg` on the PATH by default. */
  ffmpeg?: string;
  /** libvorbis quality; the default font's (`DEFAULT_SOUND_FONT.vorbisQuality`) by default. */
  quality?: number;
}

/**
 * An encoder that runs FFmpeg's libvorbis on each sample ({@link soundFontVorbisFFmpegArgs}). A sample FFmpeg refuses
 * (libvorbis refuses some rates at a given quality) is kept as PCM; FFmpeg missing is an error.
 */
export function ffmpegVorbisSampleEncoder(options: FFmpegSoundBankOptions = {}): SoundBankSampleEncoder {
  const ffmpeg = options.ffmpeg ?? 'ffmpeg';
  const quality = options.quality ?? DEFAULT_SOUND_FONT.vorbisQuality;
  return (audio, sampleRate) => {
    const result = spawnSync(ffmpeg, soundFontVorbisFFmpegArgs(sampleRate, quality), {
      input: new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength),
      maxBuffer: 1 << 30,
    });
    if (result.error !== undefined) {
      // FFmpeg refused the sample and exited before it had read all of it.
      if ((result.error as NodeJS.ErrnoException).code === 'EPIPE') return undefined;
      throw result.error;
    }
    return result.status === 0 && result.stdout.length > 0 ? new Uint8Array(result.stdout) : undefined;
  };
}

/** Rewrites a SoundFont as an SFe bank of Ogg Vorbis samples with FFmpeg ({@link compressSoundBank}). */
export function compressSoundBankWithFFmpeg(
  bytes: Uint8Array,
  options: FFmpegSoundBankOptions = {},
): Promise<CompressedSoundBank> {
  return compressSoundBank(bytes, ffmpegVorbisSampleEncoder(options), options);
}
