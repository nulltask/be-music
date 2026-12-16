// Builds the SoundFont Be-Music serves as its default for KaleidBeat `.bmd` charts: GeneralUser GS, rewritten as an
// SFe bank whose samples are Ogg Vorbis streams (docs/adr/0057-bmd-synthesis.md).
//
//   node --conditions=source scripts/build-soundfont.ts --input GeneralUser-GS.sf2 --output GeneralUser-GS.sfe
//
// The input must be the pinned release of the font (`DEFAULT_SOUND_FONT.source`); anything else is refused, so that
// what is served is known. Samples are encoded by FFmpeg's libvorbis at quality 5 (`compressSoundBankWithFFmpeg`);
// `ffmpeg` must be on the PATH (or named by `--ffmpeg`). The output is not byte-for-byte reproducible across FFmpeg
// versions, so the served file is identified by its recipe (`DEFAULT_SOUND_FONT.recipe`), not by a hash of the result.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DEFAULT_SOUND_FONT } from '../src/default-sound-font.ts';
import { compressSoundBankWithFFmpeg } from '../src/ffmpeg.ts';

const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    output: { type: 'string' },
    ffmpeg: { type: 'string', default: 'ffmpeg' },
  },
});
if (values.input === undefined || values.output === undefined) {
  throw new Error('Usage: build-soundfont.ts --input <GeneralUser-GS.sf2> --output <file> [--ffmpeg <path>]');
}

const source = readFileSync(values.input);
const sha256 = createHash('sha256').update(source).digest('hex');
if (sha256 !== DEFAULT_SOUND_FONT.source.sha256) {
  throw new Error(`The input is not ${DEFAULT_SOUND_FONT.source.name}: its SHA-256 is ${sha256}.`);
}

// The Registry compresses an uploaded font with the same function (`@be-music/audio-synth/ffmpeg`).
const {
  bytes: output,
  encoded,
  kept,
} = await compressSoundBankWithFFmpeg(source, {
  ffmpeg: values.ffmpeg,
  quality: DEFAULT_SOUND_FONT.vorbisQuality,
});
writeFileSync(values.output, output);
// eslint-disable-next-line no-console
console.log(
  `[soundfont] ${encoded} samples encoded, ${kept} kept as they were: ${source.length} -> ${output.length} bytes`,
);
