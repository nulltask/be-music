import { readLR2ObjectKind, resolveChart } from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import type { NonstopStageTiming } from './plan.ts';

function eventPosition(event: BeMusicEvent): number {
  const [numerator, denominator] = event.position;
  return event.measure + (denominator > 0 ? numerator / denominator : 0);
}

/**
 * The NONSTOP placement inputs of one stage chart ({@link NonstopStageTiming}): BMS only, with its control flow
 * already resolved. `pms` is a `.pms` chart, which LR2 reads with the PMS channel table.
 *
 * `lr2FirstNote` follows LR2's order of the lines of the file: an object before the first visible note, on a line below
 * the first one with visible notes, is where LR2 starts (the parser keeps the line order of both). Lines inside control
 * flow take no part in it.
 */
export function createNonstopStageTiming(json: BeMusicJSON, options: { pms?: boolean } = {}): NonstopStageTiming {
  const pms = options.pms === true;
  const resolved = resolveChart(json);
  const { timing, beatResolver } = resolved;
  const secondsAt = (position: number): number => {
    const measure = Math.floor(position);
    return timing.beatToSeconds(beatResolver.measureToBeat(measure, position - measure));
  };

  let firstNote = Number.POSITIVE_INFINITY;
  let lastNote = 0;
  const visible =
    json.sourceFormat === 'bmson'
      ? resolved.notes.filter((note) => note.freeZone !== true && note.judgedZone !== true).map((note) => note.event)
      : json.events;
  for (const event of visible) {
    if (json.sourceFormat !== 'bmson' && readLR2ObjectKind(event.channel, pms) !== 'note') continue;
    const position = eventPosition(event);
    firstNote = Math.min(firstNote, position);
    lastNote = Math.max(lastNote, position);
  }
  if (!Number.isFinite(firstNote)) firstNote = 0;

  const lr2FirstNote = findLR2FirstNote(json.events, pms);

  const lastTempo = timing.tempoPoints.at(-1);
  return {
    secondsAt,
    firstNote,
    ...(lr2FirstNote !== undefined ? { lr2FirstNote } : {}),
    lastNote,
    headerBPM: json.metadata.bpm,
    finalBPM: Math.abs(lastTempo?.bpm ?? json.metadata.bpm),
    firstMeasureLength: (beatResolver.measureToBeat(1) - beatResolver.measureToBeat(0)) / 4,
  };
}

function findLR2FirstNote(events: readonly BeMusicEvent[], pms: boolean): number | undefined {
  let firstNote: number | undefined;
  let firstNoteLine = Number.POSITIVE_INFINITY;
  for (const event of events) {
    if (readLR2ObjectKind(event.channel, pms) !== 'note') continue;
    firstNote = Math.min(firstNote ?? Number.POSITIVE_INFINITY, eventPosition(event));
    firstNoteLine = Math.min(firstNoteLine, event.lr2LineOrder ?? Number.POSITIVE_INFINITY);
  }
  if (firstNote === undefined) return undefined;
  for (const event of events) {
    if ((event.lr2LineOrder ?? -1) <= firstNoteLine || readLR2ObjectKind(event.channel, pms) !== 'other') continue;
    firstNote = Math.min(firstNote, eventPosition(event));
  }
  return firstNote;
}
