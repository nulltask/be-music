import type { ChartPlayVariant } from '@be-music/chart-model';
import type { LR2Skin } from '@be-music/skin-lr2';

/** `#INFORMATION` types whose sides have seven keys: 7KEYS, 14KEYS and 7KEYSBATTLE. */
const SEVEN_KEY_SKIN_TYPES: ReadonlySet<number> = new Set([0, 2, 12]);

/**
 * The key lane a 5KEYS or 10KEYS chart's key `slot` (1-5) has on an LR2 skin with seven keys to a side: the five keys
 * stay next to the scratch, so on a side whose scratch stands on the right (`#SCRATCHSIDE`, as the 2P side does without
 * one) they take keys 3 to 7. Every other lane keeps its number.
 */
export function resolveScratchSideSlot(
  slot: number,
  side: 1 | 2,
  playVariant: ChartPlayVariant | undefined,
  skin: Pick<LR2Skin, 'informationType' | 'scratchFlip'>,
): number {
  if (slot < 1 || slot > 5 || (playVariant !== '5' && playVariant !== '10')) return slot;
  if (skin.informationType === undefined || !SEVEN_KEY_SKIN_TYPES.has(skin.informationType)) return slot;
  const scratchSide = side === 2 ? skin.scratchFlip.scratchSide2P : skin.scratchFlip.scratchSide1P;
  return scratchSide === 1 ? slot + 2 : slot;
}
