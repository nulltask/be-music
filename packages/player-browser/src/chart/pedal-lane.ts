import { resolveSideKeySlot } from '@be-music/player-engine/lanes';

/** Where a lane of a nanasi pedal chart goes on an LR2 or beatoraja play skin. */
export interface PedalSkinLane {
  /** The layout the skin's lanes and lane timers are numbered by. */
  readonly layout: '9' | '10' | '14';
  readonly side: 1 | 2;
  /** The lane on its side: 1-9 on nine lanes, else 0 for the scratch and 1 and up for the keys. */
  readonly slot: number;
}

/** The layout a play skin of `skinType` numbers the lanes of a nanasi pedal chart by. */
export function resolvePedalSkinLayout(skinType: number | undefined): PedalSkinLane['layout'] {
  if (skinType === 19 || skinType === 4) return '9';
  return skinType === 3 ? '10' : '14';
}

/**
 * The lane `channel` of a nanasi pedal chart has on a play skin of `skinType` (LR2 `#INFORMATION`, beatoraja `type`),
 * or `undefined` when the skin has none for it. A FOOTPEDAL (19) or 9KEYS (4) skin takes the seven keys, the pedal and
 * the scratch as lanes 1 to 9. A double-play skin takes the pedal on its 2P scratch lane. The notes and the lane timers
 * both follow it, so a key beam and a bomb light on the lane the note falls in.
 */
export function resolvePedalSkinLane(
  channel: string,
  footPedalChannel: string,
  skinType: number | undefined,
): PedalSkinLane | undefined {
  const layout = resolvePedalSkinLayout(skinType);
  if (layout === '9') {
    const slot = channel === footPedalChannel ? 8 : channel === '16' ? 9 : resolveSideKeySlot(channel, '7');
    return slot > 0 ? { layout, side: 1, slot } : undefined;
  }
  if (channel === footPedalChannel) return { layout, side: 2, slot: 0 };
  const slot = resolveSideKeySlot(channel, layout);
  return slot >= 0 ? { layout, side: 1, slot } : undefined;
}
