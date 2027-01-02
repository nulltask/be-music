/// <reference path="./worker-modules.d.ts" />
import webPWasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import { createFontPack } from './font-pack.ts';
import bytes from './fonts.generated.bin';
import { FONTS, GLYPH_COUNT } from './fonts.generated.ts';
import type { LinkCardPictures } from './pictures.ts';
import type { LinkCard } from './card.ts';
import { createRenderer } from './renderer.ts';
import { webPDecoder } from './webp.ts';

let renderer: ReturnType<typeof createRenderer> | undefined;

/**
 * Draws `card` as a PNG in a Worker, which bundles the typefaces and resvg with it: about 11 MB uncompressed. Load
 * this module with a dynamic `import()`, so that only a request for a card pays for it.
 */
export async function drawLinkCard(card: LinkCard, pictures?: LinkCardPictures): Promise<Uint8Array> {
  renderer ??= createRenderer(wasm, createFontPack(bytes, FONTS, GLYPH_COUNT), webPDecoder(webPWasm));
  return (await renderer)(card, pictures);
}
