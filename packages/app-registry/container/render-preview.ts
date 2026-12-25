// Runs in the conversion Container (Dockerfile), bundled into render-preview.mjs by scripts/build-container.ts:
//
//   node render-preview.mjs <input> <output> <quality> <work directory>
//
// Renders a chart with its sounds (src/convert/preview-input.ts describes the input) and writes its preview as Ogg
// Vorbis: the loudest 30 seconds from a measure line, or the whole of a shorter song. Fails when the chart cannot be
// rendered or is silent.

import { encodeOggVorbis, renderPreview } from './preview-renderer.ts';

const [input, output, qualityText, directory] = process.argv.slice(2);
const quality = Number(qualityText);
if (input === undefined || output === undefined || directory === undefined || !(quality > 0)) {
  throw new Error('Usage: render-preview.mjs <input> <output> <quality> <work directory>');
}
encodeOggVorbis(await renderPreview(input, directory), output, quality);
