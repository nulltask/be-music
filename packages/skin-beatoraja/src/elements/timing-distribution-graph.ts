// Strict-typed normalization for beatoraja `timingdistributiongraph[]` declarations (`JsonSkin.TimingDistributionGraph`).
//
// The result screen's histogram of the play's timing (`SkinTimingDistributionGraph`): a bar per ms off the note, over
// bands that show the judge windows, with lines for the average and the deviation. Early judgments are right of the
// centre.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { timingGraphColor, type BeatorajaGraphColor } from './color.ts';
import { numberField } from './fields.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaTimingDistributionGraphElement {
  /** Destination id this graph targets. */
  id: BeatorajaImageId;
  /** The graph's width in its own pixels, which the destination rect stretches. */
  width: number;
  /** How wide a ms is drawn: the graph covers `width / lineWidth` ms. */
  lineWidth: number;
  /** Whether the lines of the average and of the deviation either side of it are drawn. */
  drawAverage: boolean;
  drawDev: boolean;
  /** The bars. */
  graphColor: BeatorajaGraphColor;
  averageColor: BeatorajaGraphColor;
  devColor: BeatorajaGraphColor;
  /** The bands of the judge windows, PERFECT first; the last is for the empty POOR's. */
  judgeColors: readonly BeatorajaGraphColor[];
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaTimingDistributionGraphs(input: unknown): BeatorajaTimingDistributionGraphElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaTimingDistributionGraphElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaTimingDistributionGraphElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const width = Math.max(1, Math.trunc(numberField(f, 'width', 301)));
  return {
    id,
    width,
    lineWidth: Math.min(width, Math.max(1, Math.trunc(numberField(f, 'lineWidth', 1)))),
    drawAverage: numberField(f, 'drawAverage', 1) === 1,
    drawDev: numberField(f, 'drawDev', 1) === 1,
    graphColor: timingGraphColor(f.graphColor, '00FF00FF'),
    averageColor: timingGraphColor(f.averageColor, 'FFFFFFFF'),
    devColor: timingGraphColor(f.devColor, 'FFFFFFFF'),
    judgeColors: [
      timingGraphColor(f.PGColor, '000088FF'),
      timingGraphColor(f.GRColor, '008800FF'),
      timingGraphColor(f.GDColor, '888800FF'),
      timingGraphColor(f.BDColor, '880000FF'),
      timingGraphColor(f.PRColor, '000000FF'),
    ],
    ifCodes: entry.ifCodes,
  };
}
