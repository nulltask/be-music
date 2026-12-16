// Builds the SoundFont Be-Music serves as its default for KaleidBeat `.bmd` charts: GeneralUser GS, rewritten as an
// SFe bank whose samples are Ogg Vorbis streams (docs/adr/0057-bmd-synthesis.md).
//
//   node --conditions=source scripts/build-soundfont.ts --input GeneralUser-GS.sf2 --output GeneralUser-GS.sfe
//
// The input must be the pinned release of the font (`DEFAULT_SOUND_FONT.source`); anything else is refused, so that
// what is served is known. Samples are encoded by FFmpeg's libvorbis at quality 5; `ffmpeg` must be on the PATH (or
// named by `--ffmpeg`). The output is not byte-for-byte reproducible across FFmpeg versions, so the served file is
// identified by its recipe (`DEFAULT_SOUND_FONT.recipe`), not by a hash of the result.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AudioFiles, BasicSoundBank, SoundBankLoader } from 'spessasynth_core';
import { DEFAULT_SOUND_FONT } from '../src/default-sound-font.ts';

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

function encodeVorbis(audio: Float32Array, sampleRate: number): Uint8Array | undefined {
  const result = spawnSync(
    values.ffmpeg,
    [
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
      String(DEFAULT_SOUND_FONT.vorbisQuality),
      '-map_metadata',
      '-1',
      '-fflags',
      '+bitexact',
      '-flags:a',
      '+bitexact',
      '-f',
      'ogg',
      'pipe:1',
    ],
    { input: new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength), maxBuffer: 1 << 30 },
  );
  if (result.error !== undefined) throw result.error;
  return result.status === 0 && result.stdout.length > 0 ? new Uint8Array(result.stdout) : undefined;
}

await BasicSoundBank.ready;
const bank = SoundBankLoader.fromArrayBuffer(
  source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength),
);
let encoded = 0;
let kept = 0;
for (const sample of bank.samples) {
  const raw = sample.getRawData();
  if (sample.sampleRate === 0 || sample.sampleLength < 2 || (raw !== undefined && AudioFiles.isCompressed(raw))) {
    kept += 1;
    continue;
  }
  // libvorbis refuses some sample rates at a given quality; such a sample stays as PCM.
  const stream = encodeVorbis(sample.getAudioData(), sample.sampleRate);
  if (stream === undefined) {
    kept += 1;
    continue;
  }
  sample.setRawData(stream, sample.sampleLength);
  encoded += 1;
}
const output = new Uint8Array(bank.writeSFe());
writeFileSync(values.output, output);
// eslint-disable-next-line no-console
console.log(
  `[soundfont] ${encoded} samples encoded, ${kept} kept as they were: ${source.length} -> ${output.length} bytes`,
);
