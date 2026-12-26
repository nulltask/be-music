import { isFreeZoneChannel, type ChartPlayVariant } from '@be-music/chart-model';

/**
 * The lane a note draws on: a FREE ZONE column (`17` / `27`) has no lane of its own and draws on its side's scratch
 * (`16` / `26`), whichever objects placed the zone. Every other channel draws on its own lane, the foot pedal of a nanasi
 * pedal chart (`footPedalChannel`) among them, though it can be on `17`.
 */
export function resolveNoteDrawChannel(channel: string, variant: ChartPlayVariant, footPedalChannel?: string): string {
  if (channel === footPedalChannel) return channel;
  return isFreeZoneChannel(channel, variant) ? `${channel[0]}6` : channel;
}
