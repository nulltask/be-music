/**
 * How beatoraja counts a chart's notes: which lanes are scratches (`Mode.scratchKey`) and the notes by kind
 * (`SongInformation`, numbers 350-353), each counted as `countBeatorajaNote` (`BMSModelUtils.getTotalNotes`) counts it.
 * Everything that counts a chart's notes for a beatoraja skin or course asks here, and reads the chart's resolved notes,
 * so `#LNOBJ`, `#LNTYPE` and bmson long notes count as they play.
 */

import { countBeatorajaNote, findPlayModeLane, type ResolvedChart } from '@be-music/chart-model';

export interface NoteBreakdown {
  /** Key taps (350). */
  normal: number;
  /** Long notes on keys (351); a CN or HCN counts its end too. */
  ln: number;
  /** Scratch taps (352). */
  scratch: number;
  /** Long notes on scratches (353); a CN or HCN counts its end too. */
  bss: number;
}

/**
 * Whether a lane is a scratch to beatoraja: the turntable, or either direction of the 24 / 48 KEY wheel. The channel
 * alone does not tell it: `16` is key 6 of a BME-type 9 KEY chart and of a keyboard, and `26` can be a foot pedal.
 */
export function isBeatorajaScratchLane(
  channel: string,
  { playVariant, footPedalChannel }: Pick<ResolvedChart, 'playVariant' | 'footPedalChannel'>,
): boolean {
  if (channel === footPedalChannel) return false;
  const kind = findPlayModeLane(playVariant, channel)?.kind;
  return kind !== undefined && kind !== 'key';
}

/** The chart's notes by kind. */
export function computeBeatorajaNoteBreakdown(chart: ResolvedChart): NoteBreakdown {
  const result: NoteBreakdown = { normal: 0, ln: 0, scratch: 0, bss: 0 };
  for (const note of chart.notes) {
    const count = countBeatorajaNote(note);
    const scratch = isBeatorajaScratchLane(note.channel, chart);
    if (note.kind === 'ln') result[scratch ? 'bss' : 'ln'] += count;
    else result[scratch ? 'scratch' : 'normal'] += count;
  }
  return result;
}
