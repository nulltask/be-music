import { chromesthesiaSkin } from './chromesthesia/index.ts';
import { nativeSkin } from './native/index.ts';
import { plainSkin } from './plain/index.ts';
import { synesthesiaSkin } from './synesthesia/index.ts';
import type { BeMusicSkin } from '@be-music/player-skin-sdk';

/**
 * The Be-Music Skins a player loads by default, in picker order; the first is the default. More skins, such as
 * third-party ones, are added to a registry with `BeMusicSkinRegistry.add`.
 */
export const BUILT_IN_BE_MUSIC_SKINS: readonly BeMusicSkin[] = [
  synesthesiaSkin,
  chromesthesiaSkin,
  plainSkin,
  nativeSkin,
];
