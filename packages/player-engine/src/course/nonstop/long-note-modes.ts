import { isLongNoteMode, resolveChartLongNoteMode, type LongNoteMode, type ResolvedNote } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { StitchedObject } from './seams.ts';

/** Whether a chart names no long-note mode, so that a course or the player's LN MODE chooses it. */
export function leavesLongNoteModeOpen(json: BeMusicJSON): boolean {
  return json.metadata.lnMode === undefined && resolveChartLongNoteMode(json) === 1;
}

/**
 * Whether a long note of `json` takes its mode from LN MODE: neither the chart nor the note names one (`#CNOBJ`, bmson
 * `t`, or a mode a stitched chart carries over). `note` is resolved from `json` as it is, before LN MODE applies. An LRX
 * long note always has the same mode.
 */
export function isOpenLongNote(json: BeMusicJSON, { event, lnMode }: Pick<ResolvedNote, 'event' | 'lnMode'>): boolean {
  return (
    json.sourceFormat !== 'lrx' &&
    lnMode === 1 &&
    leavesLongNoteModeOpen(json) &&
    !isLongNoteMode(event.bmson?.t) &&
    event.prepared?.lnMode === undefined
  );
}

/** What the stitched chart says of the mode of a stage's long note ({@link StitchedObject.longNoteMode}). */
export function stitchedLongNoteMode(
  stage: BeMusicJSON,
  note: Pick<ResolvedNote, 'event' | 'lnMode'>,
): LongNoteMode | 'open' | undefined {
  return isOpenLongNote(stage, note) ? 'open' : note.lnMode;
}

/**
 * Gives the long notes of a stitched chart the modes their stages name, and leaves those of a stage that names none
 * open. The player's LN MODE applies to the stitched chart as it does to any other, and so gives each note the mode it
 * has when its stage is played alone. A bmson note names its own mode. A BMS chart has one mode for all of its long
 * notes, so when they differ, the named ones keep theirs in {@link StitchedObject.prepared}.
 */
export function writeLongNoteModes(chart: BeMusicJSON, objects: readonly StitchedObject[]): void {
  // A head the seam turned into background sound is no long note any more.
  const longNotes = objects.filter(({ longNoteMode, channel }) => longNoteMode !== undefined && channel !== '01');
  const modes = new Set(longNotes.map(({ longNoteMode }) => longNoteMode));
  const asBmson = chart.sourceFormat === 'bmson';
  if (!asBmson && modes.size === 1) {
    const [mode] = modes;
    if (mode !== 'open') chart.metadata.lnMode = mode;
    return;
  }
  for (const object of longNotes) {
    const { longNoteMode: mode } = object;
    if (mode === 'open') continue;
    if (asBmson) object.bmson = { ...object.bmson, t: mode };
    else object.prepared = { ...object.prepared, lnMode: mode };
  }
}
