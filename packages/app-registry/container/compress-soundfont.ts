// Runs in the conversion Container (Dockerfile), bundled into compress-soundfont.mjs by scripts/build-container.ts:
//
//   node compress-soundfont.mjs <input> <output> <quality>
//
// Rewrites a SoundFont as an SFe bank of Ogg Vorbis samples, as Be-Music's default font is built
// (`@be-music/audio-synth/ffmpeg`, docs/adr/0057-bmd-synthesis.md), with the FFmpeg on the PATH. Samples that are
// already compressed stay as they are. Prints what it encoded and kept as one JSON line.

import { readFileSync, writeFileSync } from 'node:fs';
import { compressSoundBankWithFFmpeg } from '@be-music/audio-synth/ffmpeg';

const [input, output, qualityText] = process.argv.slice(2);
const quality = Number(qualityText);
if (input === undefined || output === undefined || !Number.isFinite(quality)) {
  throw new Error('Usage: compress-soundfont.mjs <input> <output> <quality>');
}
const result = await compressSoundBankWithFFmpeg(readFileSync(input), { quality });
writeFileSync(output, result.bytes);
// eslint-disable-next-line no-console
console.log(JSON.stringify({ encoded: result.encoded, kept: result.kept }));
