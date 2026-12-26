/**
 * The skin of a scene as LR2 reads it: LR2 reads a skin each time its scene starts, and evaluates its `#IF` rows on the
 * options, the chart, the course and the result of that moment (`readLR2SkinForState`). The hosts read it before they
 * make the view, since the rows also decide the scene's timing.
 */

import type { PlayOptions } from '@be-music/player-scene-model';
import { readLR2SkinForState, type LR2Skin } from '@be-music/skin-lr2';
import {
  resolveLR2DecideState,
  resolveLR2ResultState,
  resolveLR2SelectState,
  type LR2DecideInput,
  type LR2ResultInput,
} from '@be-music/skin-lr2/state';

/** The decide or play skin for the chart about to be played, with its options and course. */
export function readLR2SongSkin(skin: LR2Skin, input: Omit<LR2DecideInput, 'customOps'>): LR2Skin {
  return readLR2SkinForState(skin, resolveLR2DecideState({ ...input, customOps: skin.customOps }).ops);
}

/** The result skin for the result shown. */
export function readLR2ResultSkin(skin: LR2Skin, input: Omit<LR2ResultInput, 'customOps'>): LR2Skin {
  return readLR2SkinForState(skin, resolveLR2ResultState({ ...input, customOps: skin.customOps }).ops);
}

/** The select skin for the options the screen starts with. */
export function readLR2SelectSkin(skin: LR2Skin, options: PlayOptions): LR2Skin {
  return readLR2SkinForState(skin, resolveLR2SelectState({ options, customOps: skin.customOps }).ops);
}
