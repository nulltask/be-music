import type { LR2LoadedFont } from '../../skin/lr2/bitmap-text.ts';
import { releaseTexturesOnHost, type TextureReleaseHost } from '../../stage/pixi-utils.ts';

/**
 * Destroys the glyph sheets of the `#LR2FONT` fonts a select, decide or result view loaded. Each view decodes its own
 * and is their only owner, so it calls this when it is disposed, when it takes another skin, and when a load lands
 * after either.
 */
export function releaseLR2FontSheets(
  host: TextureReleaseHost | undefined,
  fonts: ReadonlyMap<number, LR2LoadedFont>,
): void {
  releaseTexturesOnHost(
    host,
    [...fonts.values()].flatMap((font) => [...font.textures.values()]),
  );
}
