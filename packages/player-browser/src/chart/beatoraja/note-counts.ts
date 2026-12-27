/**
 * How beatoraja counts a chart's notes: which lanes are scratches (`Mode.scratchKey`), how many notes one note is
 * (`BMSModelUtils.getTotalNotes`), and the notes by kind (`SongInformation`, numbers 350-353). Everything that counts a
 * chart's notes for a beatoraja skin or course asks here, and reads the chart's resolved notes, so `#LNOBJ`, `#LNTYPE`
 * and bmson long notes count as they play.
 */

import { findPlayModeLane, type ResolvedChart, type ResolvedNote } from '@be-music/chart-model';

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

/**
 * How many notes beatoraja counts a note as: 2 for a CN or HCN, whose end is judged on its own, else 1. KaleidBeat's HLN,
 * which beatoraja does not know, has no end to count, as an LN. beatoraja drops FREE ZONE (`17` / `27`), and reads no
 * KaleidBeat zone object either, so both are 0 and the taps inside a judged zone are plain notes.
 */
export function countBeatorajaNote(note: ResolvedNote, { lnMode }: Pick<ResolvedChart, 'lnMode'>): 0 | 1 | 2 {
  if (note.freeZone === true || note.judgedZone === true) return 0;
  if (note.kind !== 'ln') return 1;
  const mode = note.lnMode ?? lnMode;
  return mode === 2 || mode === 3 ? 2 : 1;
}

/** The chart's notes by kind. */
export function computeBeatorajaNoteBreakdown(chart: ResolvedChart): NoteBreakdown {
  const result: NoteBreakdown = { normal: 0, ln: 0, scratch: 0, bss: 0 };
  for (const note of chart.notes) {
    const count = countBeatorajaNote(note, chart);
    const scratch = isBeatorajaScratchLane(note.channel, chart);
    if (note.kind === 'ln') result[scratch ? 'bss' : 'ln'] += count;
    else result[scratch ? 'scratch' : 'normal'] += count;
  }
  return result;
}
