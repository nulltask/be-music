// Runs in the conversion Container (Dockerfile), bundled into compress-soundfont.mjs by scripts/build-container.ts:
//
//   node compress-soundfont.mjs <input> <output> <quality> [<keep>]
//
// Rewrites a SoundFont as an SFe bank of Ogg Vorbis samples, as Be-Music's default font is built
// (`@be-music/audio-synth/ffmpeg`, docs/adr/0057-bmd-synthesis.md), with the FFmpeg on the PATH. Samples that are
// already compressed stay as they are. With a keep file, a `.bmd` sound definition a line, it first removes what none
// of those sounds plays; a line that is not a definition is an error. Prints what it removed, encoded and kept as one
// JSON line.

import { readFileSync, writeFileSync } from 'node:fs';
import { parseBMDSoundDefinition } from '@be-music/chart-model';
import { compressSoundBankWithFFmpeg } from '@be-music/audio-synth/ffmpeg';

const [input, output, qualityText, keepPath] = process.argv.slice(2);
const quality = Number(qualityText);
if (input === undefined || output === undefined || !Number.isFinite(quality)) {
  throw new Error('Usage: compress-soundfont.mjs <input> <output> <quality> [<keep>]');
}
const keep =
  keepPath === undefined
    ? undefined
    : readFileSync(keepPath, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => {
          const definition = parseBMDSoundDefinition(line);
          if (definition === undefined) throw new Error(`Not a sound definition: ${line.slice(0, 80)}`);
          return definition;
        });
const result = await compressSoundBankWithFFmpeg(readFileSync(input), {
  quality,
  ...(keep === undefined ? {} : { keep }),
});
writeFileSync(output, result.bytes);
// eslint-disable-next-line no-console
console.log(JSON.stringify({ trimmed: result.trimmed ?? null, encoded: result.encoded, kept: result.kept }));
