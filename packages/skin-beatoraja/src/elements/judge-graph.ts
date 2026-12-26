// Strict-typed normalization for beatoraja `judgegraph[]` declarations (`JsonSkin.JudgeGraph`).
//
// `judgegraph` stacks the notes of each second of the chart (`SkinNoteDistributionGraph`): by kind (type 0), by the
// judgment they got (1), or by judgment parted into early and late (2). The renderer reads the seconds from host
// callbacks (`resolveNoteDistribution()` and `resolveJudgeStateBuckets(type)`).

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { numberField } from './convert.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaJudgeGraphElement {
  /** Destination id this judgegraph targets. Same id space as `image[]` / `graph[]` / `text[]`. */
  id: BeatorajaImageId;
  /** What the notes are stacked by: 0 their kind, 1 their judgment, 2 their judgment, early or late. */
  type: number;
  /** `1` leaves the backdrop out. */
  backTexOff: number;
  /** How long the stacks take to open from the left, in ms from the scene's start. */
  delay: number;
  /** `1` stacks from the last kind or judgment up. */
  orderReverse: number;
  /** `1` leaves no gap between the notes of a stack. */
  noGap: number;
  /** `1` leaves no gap between the stacks. */
  noGapX: number;
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaJudgeGraphs(input: unknown): BeatorajaJudgeGraphElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaJudgeGraphElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaJudgeGraphElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  return {
    id,
    type: numberField(f, 'type', 0),
    backTexOff: numberField(f, 'backTexOff', 0),
    delay: numberField(f, 'delay', 500),
    orderReverse: numberField(f, 'orderReverse', 0),
    noGap: numberField(f, 'noGap', 0),
    noGapX: numberField(f, 'noGapX', 0),
    ifCodes: entry.ifCodes,
  };
}
