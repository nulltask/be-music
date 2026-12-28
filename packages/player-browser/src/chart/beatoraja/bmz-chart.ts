// What bmz-player's skin ids read of a chart: the BPM its notes move at, and the kinds of its long notes.

import type { ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { BMZ_LONG_NOTE_KIND, type BMZBPMSegment } from '@be-music/skin-beatoraja/scene';

/**
 * The BPM the notes of `chart` move at over its time: its BPM × `#SCROLL`, and 0 through a STOP. It ends where LR2's
 * negative BPM turns the chart around, since no tempo applies past that point.
 */
export function collectBMZBPMSegments({ timing, scroll }: Pick<ResolvedChart, 'timing' | 'scroll'>): BMZBPMSegment[] {
  const stops = new Map<number, number>();
  for (const { beat, seconds } of timing.stopPoints) {
    if (seconds > 0) stops.set(beat, (stops.get(beat) ?? 0) + seconds);
  }
  const lastBeat = timing.reversal?.beat ?? Number.POSITIVE_INFINITY;
  const beats = [
    ...new Set([0, ...timing.tempoPoints.map(({ beat }) => beat), ...scroll.map(({ beat }) => beat), ...stops.keys()]),
  ]
    .filter((beat) => beat < lastBeat)
    .sort((a, b) => a - b);
  const segments: BMZBPMSegment[] = [];
  let scrollIndex = 0;
  let rate = 1;
  for (const beat of beats) {
    while (scrollIndex < scroll.length && scroll[scrollIndex]!.beat <= beat) rate = scroll[scrollIndex++]!.speed;
    const seconds = timing.beatToSeconds(beat);
    // LR2's timing table can run backwards; its later entries have no place on the clock.
    if (seconds < (segments.at(-1)?.seconds ?? Number.NEGATIVE_INFINITY)) break;
    const bpm = timing.bpmAtBeat(beat) * rate;
    const stopSeconds = stops.get(beat);
    if (stopSeconds === undefined) segments.push({ seconds, bpm });
    else segments.push({ seconds, bpm: 0 }, { seconds: seconds + stopSeconds, bpm });
  }
  return segments;
}

/** The long-note mode a chart names for itself (`#LNMODE`, bmson `ln_type`), numbered from 1. */
export function chartOwnLongNoteMode(json: BeMusicJSON): number | undefined {
  if (json.sourceFormat === 'bms') return json.bms.lnMode;
  const lnType = json.bmson.info.lnType;
  return lnType === undefined || lnType === 0 ? undefined : lnType;
}

/** The kinds of long note in `chart` as written, as the bits of `BMZ_LONG_NOTE_KIND`; 0 without any. */
export function resolveBMZLongNoteProfile({ source, notes }: Pick<ResolvedChart, 'source' | 'notes'>): number {
  const defaultIsOpen = chartOwnLongNoteMode(source) === undefined;
  let profile = 0;
  for (const { kind, lnMode, freeZone, judgedZone, event } of notes) {
    if (kind !== 'ln' || freeZone === true || judgedZone === true) continue;
    if (lnMode === 2) profile |= BMZ_LONG_NOTE_KIND.CN;
    else if (lnMode === 3) profile |= BMZ_LONG_NOTE_KIND.HCN;
    // The chart model reads a long note without a kind as an LN. bmz-player has no bit for any other kind.
    else if (lnMode === undefined || lnMode === 1) {
      const open = defaultIsOpen && event.bmson?.t !== 1;
      profile |= open ? BMZ_LONG_NOTE_KIND.UNDEFINED : BMZ_LONG_NOTE_KIND.LN;
    }
  }
  return profile;
}
