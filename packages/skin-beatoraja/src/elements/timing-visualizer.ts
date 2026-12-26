// Strict-typed normalization for beatoraja `timingvisualizer[]` declarations (`JsonSkin.TimingVisualizer`).
//
// The play screen's timing display (`SkinTimingVisualizer`): the judge windows as bands across the destination, and a
// line per recent judgment, fainter the older it is. Early judgments are right of the centre: beatoraja counts a note's
// time minus the press's.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { timingGraphColor, type BeatorajaGraphColor } from './color.ts';
import { numberField } from './fields.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaTimingVisualizerElement {
  /** Destination id this visualizer targets. Same id space as `image[]` / `graph[]` / `text[]`. */
  id: BeatorajaImageId;
  /**
   * How many skin pixels the lines spread over, `judgeWidthMillis` either side of the centre. The bands fill the
   * destination whatever its width is; the lines keep this scale.
   */
  width: number;
  /** The half-width of the display in ms. */
  judgeWidthMillis: number;
  /** The width of the lines in skin pixels (1..4). */
  lineWidth: number;
  /** Whether a line is shorter the older it is. */
  drawDecay: boolean;
  /** The lines; the latest one has this opacity. */
  lineColor: BeatorajaGraphColor;
  /** The ms in the middle, until PERFECT's band covers the rest. */
  centerColor: BeatorajaGraphColor;
  /** The bands of the judge windows, PERFECT first; the last is for the empty POOR's (`transparent` leaves it out). */
  judgeColors: readonly BeatorajaGraphColor[];
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaTimingVisualizers(input: unknown): BeatorajaTimingVisualizerElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaTimingVisualizerElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaTimingVisualizerElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const int = (key: string, fallback: number): number => Math.trunc(numberField(f, key, fallback));
  const poor = timingGraphColor(f.PRColor ?? f.prColor, '000000FF');
  return {
    id,
    width: int('width', 301),
    judgeWidthMillis: Math.max(0, int('judgeWidthMillis', 150)),
    lineWidth: Math.min(4, Math.max(1, int('lineWidth', 1))),
    drawDecay: int('drawDecay', 1) === 1,
    lineColor: timingGraphColor(f.lineColor, '00FF00FF'),
    centerColor: timingGraphColor(f.centerColor, 'FFFFFFFF'),
    judgeColors: [
      timingGraphColor(f.PGColor ?? f.pgColor, '000088FF'),
      timingGraphColor(f.GRColor ?? f.grColor, '008800FF'),
      timingGraphColor(f.GDColor ?? f.gdColor, '888800FF'),
      timingGraphColor(f.BDColor ?? f.bdColor, '880000FF'),
      int('transparent', 0) === 1 ? { color: poor.color, alpha: 0 } : poor,
    ],
    ifCodes: entry.ifCodes,
  };
}
