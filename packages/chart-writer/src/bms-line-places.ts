import { compareLineOrders } from '@be-music/chart-model';
import { listPlacesOutsideControlFlow } from '@be-music/chart-parser/core';
import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';

/** An object line or a measure length outside control flow, or an object of one. */
interface ObjectLine {
  readonly measure: number;
  readonly channel: string;
  readonly bmsLineOrder?: number;
}

/**
 * Tells where the lines outside control flow go among the branches. A place is the index in `bms.controlFlow` of the
 * entry a line is written before, or the length of that list for one below every entry. 0 is above every branch.
 */
export interface LinePlaces {
  ofObjectLine(line: ObjectLine): number;
  /** `index` is the one the line has in `listWAVDeclarations`. */
  ofWAVLine(index: number): number;
}

/**
 * The places that keep what the order of the lines decides, which is all BMS files tell it by: which of the lines counts
 * where a branch and a line outside set the same thing, and how LR2 groups the sounds. A line goes above every branch
 * unless one has an earlier line of its measure and channel, or an earlier `#WAVxx` line. Then it goes below that branch.
 */
export function createLinePlaces(json: BeMusicJSON): LinePlaces {
  const { controlFlow } = json.bms;
  /** The object lines of the branches, by measure and channel. */
  const objectLines = new Map<string, Array<{ readonly index: number; readonly bmsLineOrder?: number }>>();
  const wavLines: Array<{ readonly index: number; readonly above: number }> = [];
  for (const [index, entry] of controlFlow.entries()) {
    if (entry.kind === 'header' && entry.wavLinesAbove !== undefined)
      wavLines.push({ index, above: entry.wavLinesAbove });
    if (entry.kind !== 'object') continue;
    const key = `${entry.measure}:${normalizeChannel(entry.channel)}`;
    let lines = objectLines.get(key);
    if (lines === undefined) objectLines.set(key, (lines = []));
    for (const { bmsLineOrder } of entry.measureLength === undefined ? entry.events : [entry])
      lines.push({ index, bmsLineOrder });
  }

  const outside = listPlacesOutsideControlFlow(controlFlow);
  // Nothing can go below a branch that is never closed.
  const last = outside.lastIndexOf(true);
  const below = (index: number): number => {
    let place = index + 1;
    while (place < last && !outside[place]) place += 1;
    return Math.min(place, last);
  };
  return {
    ofObjectLine(line) {
      const channel = normalizeChannel(line.channel);
      let place = 0;
      for (const branchLine of objectLines.get(`${line.measure}:${channel}`) ?? [])
        if (compareLineOrders(branchLine, line, channel) < 0) place = below(branchLine.index);
      return place;
    },
    ofWAVLine(index) {
      let place = 0;
      for (const branchLine of wavLines) if (branchLine.above <= index) place = below(branchLine.index);
      return place;
    },
  };
}
