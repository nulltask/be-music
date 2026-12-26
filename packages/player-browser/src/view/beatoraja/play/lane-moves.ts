import { mapBMSLongNoteChannelToPlayable, type ChartPlayVariant } from '@be-music/chart-model';
import { resolveSideKeySlot } from '@be-music/player-engine/lanes';
import { resolveBeatorajaLanePlacement, type BeatorajaLaneMove } from '@be-music/skin-beatoraja/scene';
import { flipDPChannel } from '../../../chart/beatoraja/dp-flip.ts';

/** A note of the play: the lane it is played on, and the chart's event it came from. */
export interface MovedNote {
  readonly channel: string;
  readonly event: { readonly channel: string };
}

/**
 * Which of the chart's lanes each lane plays, read off the notes a lane option arranged: one move per lane, its first
 * note's. DP FLIP (`flipped`) swaps the sides before the lane option, as beatoraja does, so the chart's lanes are the
 * flipped ones.
 */
export function resolveLaneMoves(
  notes: readonly MovedNote[],
  playVariant: ChartPlayVariant,
  flipped: boolean,
): BeatorajaLaneMove[] {
  const placementOf = (channel: string) =>
    resolveBeatorajaLanePlacement(channel, playVariant, resolveSideKeySlot(channel, playVariant));
  const moves: BeatorajaLaneMove[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    if (seen.has(note.channel)) continue;
    seen.add(note.channel);
    const source = mapBMSLongNoteChannelToPlayable(note.event.channel) ?? note.event.channel;
    const to = placementOf(note.channel);
    const from = placementOf(flipped ? flipDPChannel(source) : source);
    if (to.lane === undefined || from.lane === undefined || to.side === 3 || from.side !== to.side) continue;
    moves.push({ side: to.side, from: from.lane, to: to.lane });
  }
  return moves;
}
