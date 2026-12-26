import type { ChartPlayVariant } from '@be-music/chart-model';
import { isScratchLaneForVariant } from './lane-geometry.ts';

/**
 * How many keys wide the lanes of a touch layout are together, whose keys are all one width: a scratch counts
 * `scratchWeight` of them and a foot pedal `pedalWeight`. Without channels, `laneCount` keys (8 by default).
 */
export function resolveTouchLaneUnits(
  channels: readonly string[] | undefined,
  laneCount: number | undefined,
  playVariant: ChartPlayVariant | undefined,
  footPedalChannel: string | undefined,
  weights: { readonly scratchWeight: number; readonly pedalWeight: number },
): number {
  if (!channels || channels.length === 0) return Math.max(1, Math.trunc(laneCount ?? 8));
  return channels.reduce((sum, channel) => {
    if (channel === footPedalChannel) return sum + weights.pedalWeight;
    return sum + (isScratchLaneForVariant(channel, playVariant) ? weights.scratchWeight : 1);
  }, 0);
}
