import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { LinkCard } from './card.ts';
import { createFontPack, type FontPack } from './font-pack.ts';
import { FONTS, GLYPH_COUNT } from './fonts.generated.ts';
import type { LinkCardPictures } from './pictures.ts';
import { createRenderer } from './renderer.ts';
import { webPDecoder } from './webp.ts';

let renderer: ReturnType<typeof createRenderer> | undefined;

/** The cards' typefaces, read from disk. */
export async function loadFontPack(): Promise<FontPack> {
  const file = await readFile(new URL('./fonts.generated.bin', import.meta.url));
  return createFontPack(new Uint8Array(file).buffer, FONTS, GLYPH_COUNT);
}

/** Draws `card` as a PNG in Node, for tests and for the pictures a build makes. */
export async function drawLinkCard(card: LinkCard, pictures?: LinkCardPictures): Promise<Uint8Array> {
  renderer ??= (async () => {
    const { resolve } = createRequire(import.meta.url);
    const [wasm, webP, fonts] = await Promise.all([
      readFile(resolve('@resvg/resvg-wasm/index_bg.wasm')),
      readFile(resolve('@jsquash/webp/codec/dec/webp_dec.wasm')),
      loadFontPack(),
    ]);
    return createRenderer(new Uint8Array(wasm), fonts, webPDecoder(await WebAssembly.compile(new Uint8Array(webP))));
  })();
  return (await renderer)(card, pictures);
}
