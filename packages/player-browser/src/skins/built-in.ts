import { nativeSkin } from './native/index.ts';
import { plainSkin } from './plain/index.ts';
import { synesthesiaSkin } from './synesthesia/index.ts';
import type { BuiltInSkinId } from './built-in-features.ts';
import type { BeMusicSkin } from '@be-music/player-skin-sdk';

/** The built-in skins by id, in picker order. A new one starts in `built-in-features.ts`, with its id and features. */
const BUILT_IN_SKINS: Readonly<Record<BuiltInSkinId, BeMusicSkin>> = {
  synesthesia: synesthesiaSkin,
  plain: plainSkin,
  native: nativeSkin,
};

/**
 * The Be-Music Skins a player loads by default, in picker order; the first is the default. More skins, such as
 * third-party ones, are added to a registry with `BeMusicSkinRegistry.add`.
 */
export const BUILT_IN_BE_MUSIC_SKINS: readonly BeMusicSkin[] = Object.values(BUILT_IN_SKINS);
