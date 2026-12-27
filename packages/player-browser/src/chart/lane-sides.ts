import { resolveLaneSide, type ChartPlayVariant } from '@be-music/chart-model';
import type { PlaySide } from '@be-music/player-scene-model';

/**
 * The play sides with a lane among a play's `laneChannels`, 1P first: the sides it keeps lane covers for. A 9 KEY, generic
 * keyboard or foot pedal play is one side, whichever channels its lanes are on ({@link resolveLaneSide}).
 */
export function resolveLaneSides(
  laneChannels: readonly string[],
  playVariant: ChartPlayVariant,
  footPedalChannel?: string,
): PlaySide[] {
  return (['1P', '2P'] as const).filter((side) =>
    laneChannels.some((channel) => resolveLaneSide(channel, playVariant, footPedalChannel) === side),
  );
}
