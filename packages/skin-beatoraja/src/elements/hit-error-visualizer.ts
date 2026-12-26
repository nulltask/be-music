// Strict-typed normalization for beatoraja `hiterrorvisualizer[]` declarations (`JsonSkin.HitErrorVisualizer`).
//
// The play screen's hit error meter (`SkinHitErrorVisualizer`): a tick per recent judgment, early ones left of the
// centre line, and a marker for their exponential moving average. It draws no judge bands, which a
// `timingvisualizer[]` does.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { timingGraphColor, type BeatorajaGraphColor } from './color.ts';
import { numberField } from './fields.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaHitErrorVisualizerElement {
  /** Destination id this visualizer targets. */
  id: BeatorajaImageId;
  /** The meter's width in its own pixels, which cover `judgeWidthMillis` either side; the destination stretches it. */
  width: number;
  judgeWidthMillis: number;
  /** The width of the ticks and lines (1..4). */
  lineWidth: number;
  /** Whether a tick has its judgment's colour; else `lineColor`, fainter the older it is. */
  colorMode: boolean;
  /** Whether the ticks are drawn. */
  hitErrorMode: boolean;
  /** The marker of the moving average: 0 none, 1 a line, 2 a triangle, 3 both. */
  emaMode: number;
  lineColor: BeatorajaGraphColor;
  centerColor: BeatorajaGraphColor;
  emaColor: BeatorajaGraphColor;
  /** The ticks' colours, PERFECT first; the last is for a judgment outside the BAD window. */
  judgeColors: readonly BeatorajaGraphColor[];
  /** The weight of the latest judgment in the moving average. */
  alpha: number;
  /** How many judgments the meter shows (1..100). */
  windowLength: number;
  /** Whether a tick is shorter the older it is. */
  drawDecay: boolean;
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaHitErrorVisualizers(input: unknown): BeatorajaHitErrorVisualizerElement[] {
  const out: BeatorajaHitErrorVisualizerElement[] = [];
  for (const entry of flattenBeatorajaElements(input)) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaHitErrorVisualizerElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const int = (key: string, fallback: number): number => Math.trunc(numberField(f, key, fallback));
  const poor = timingGraphColor(f.PRColor, 'CC292980');
  return {
    id,
    width: Math.max(1, int('width', 301)),
    judgeWidthMillis: Math.max(0, int('judgeWidthMillis', 150)),
    lineWidth: Math.min(4, Math.max(1, int('lineWidth', 1))),
    colorMode: int('colorMode', 1) === 1,
    hitErrorMode: int('hiterrorMode', 1) === 1,
    emaMode: int('emaMode', 1),
    lineColor: timingGraphColor(f.lineColor, '99CCFF80'),
    centerColor: timingGraphColor(f.centerColor, 'FFFFFFFF'),
    emaColor: timingGraphColor(f.emaColor, 'FF0000FF'),
    judgeColors: [
      timingGraphColor(f.PGColor, '99CCFF80'),
      timingGraphColor(f.GRColor, 'F2CB3080'),
      timingGraphColor(f.GDColor, '14CC8f80'),
      timingGraphColor(f.BDColor, 'FF1AB380'),
      int('transparent', 0) === 1 ? { color: poor.color, alpha: 0 } : poor,
    ],
    alpha: numberField(f, 'alpha', 0.1),
    windowLength: Math.min(100, Math.max(1, int('windowLength', 30))),
    drawDecay: int('drawDecay', 1) === 1,
    ifCodes: entry.ifCodes,
  };
}
