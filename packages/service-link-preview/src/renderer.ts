import { initWasm, Resvg, type InitInput } from '@resvg/resvg-wasm';
import { LINK_CARD_WIDTH, linkCardSVG } from './card.ts';
import type { FontPack } from './font-pack.ts';
import { cardPicture, type DecodeWebP } from './pictures.ts';
import type { DrawLinkCard } from './response.ts';

/** Draws cards as PNG pictures with resvg, whose module is `wasm`. Call it once per isolate or process. */
export async function createRenderer(wasm: InitInput, fonts: FontPack, decodeWebP: DecodeWebP): Promise<DrawLinkCard> {
  await initWasm(wasm);
  return async (card, pictures = {}) => {
    const [avatar, icon, stageFile, banner] = await Promise.all(
      [pictures.avatar, pictures.icon, pictures.stageFile, pictures.banner].map((file) =>
        cardPicture(file, decodeWebP),
      ),
    );
    const { avatarShape } = pictures;
    const svg = linkCardSVG(card, fonts, { avatar, icon, avatarShape, stageFile, banner });
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: LINK_CARD_WIDTH },
      // The markup counts as text here: it is Latin, which every card has anyway.
      font: { fontBuffers: fonts.filesFor(linkCardSVG(card, fonts)), defaultFontFamily: 'Inter Tight' },
    });
    try {
      const image = resvg.render();
      try {
        return image.asPng();
      } finally {
        image.free();
      }
    } finally {
      resvg.free();
    }
  };
}
