// The built-in Be-Music Skins the default family draws with, and the fonts the page waits for before the app starts.

import {
  BUILT_IN_BE_MUSIC_SKINS,
  createBeMusicSkinRegistry,
  type BeMusicSkinRegistry,
} from '@be-music/player-browser/skin';
import type { BeMusicSkin } from '@be-music/player-skin-sdk';

/**
 * "Add skin" (a Be-Music Skin module from a URL) is on hold: the code stays, and turning this on brings it back. LR2 themes
 * and beatoraja skins are not affected: they load from a drop, `?skin=` or the skin ZIP URL as before.
 */
export const ADD_SKIN_ENABLED: boolean = false;

/** Built-in Be-Music Skins the default family can render with; the Options dialog's "Built-in skin" picks one. */
export const BE_MUSIC_SKINS: BeMusicSkinRegistry = createBeMusicSkinRegistry(BUILT_IN_BE_MUSIC_SKINS);

/** Loads an added skin's faces in the background, so its first frame doesn't rasterize with a fallback font. */
export function loadSkinFonts(skin: BeMusicSkin): void {
  if (!('fonts' in document)) return;
  for (const font of skin.fontLoads) void document.fonts.load(font).catch(() => {});
}

/**
 * Every registered skin's faces, so switching skins never rasterizes a first frame with a fallback font. The player's
 * own text uses the system faces and needs none.
 */
const DEFAULT_UI_FONT_LOADS: readonly string[] = [...new Set(BE_MUSIC_SKINS.skins.flatMap((skin) => skin.fontLoads))];

/**
 * Waits for {@link DEFAULT_UI_FONT_LOADS}, but no longer than 1.5 s, so a slow network does not hold the player back. A face
 * that comes later, and the Japanese slices the browser fetches as characters need them, are drawn in when they arrive
 * (`font-arrival.ts` in player-browser).
 */
export async function waitForDefaultUIFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.race([
      Promise.all(DEFAULT_UI_FONT_LOADS.map((font) => document.fonts.load(font))),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 1500);
      }),
    ]);
  } catch {
    // A font file that cannot be fetched leaves its text in the browser's fallback face; the player still starts.
  }
}
