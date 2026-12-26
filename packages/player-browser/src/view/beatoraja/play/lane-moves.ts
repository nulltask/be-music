import { mapBMSLongNoteChannelToPlayable, type ChartPlayVariant } from '@be-music/chart-model';
import { resolveSideKeySlot } from '@be-music/player-engine/lanes';
import { resolveBeatorajaLanePlacement, type BeatorajaLaneMove } from '@be-music/skin-beatoraja/scene';
import { flipDPChannel } from '../../../chart/beatoraja/dp-flip.ts';

/** A note of the play: the lane it is played on, and the chart's event it came from. */
export interface MovedNote {
  readonly channel: string;
  readonly event: { readonly channel: string };
}

/** The notes of a prepared play: what a lane option did to them. */
export interface PreparedLaneNotes {
  readonly notes?: readonly MovedNote[];
  readonly sevenToNineApplied?: boolean;
}

/**
 * {@link resolveLaneMoves} of a prepared play. None before it is prepared, nor after 7 TO 9, whose keys are not the
 * chart's.
 */
export function resolvePreparedLaneMoves(
  prepared: PreparedLaneNotes | undefined,
  playVariant: ChartPlayVariant,
  flipped: boolean,
): BeatorajaLaneMove[] {
  if (prepared?.notes === undefined || prepared.sevenToNineApplied === true) return [];
  return resolveLaneMoves(prepared.notes, playVariant, flipped);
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
