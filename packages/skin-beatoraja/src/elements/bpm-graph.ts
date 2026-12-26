// Strict-typed normalization for beatoraja `bpmgraph[]` declarations (`JsonSkin.BPMGraph`).
//
// `bpmgraph` draws the chart's tempo over its time (`SkinBPMGraph`): a line per tempo, its height the tempo against the
// main BPM on a logarithmic scale and its colour telling the main, the slowest and the fastest tempo, the others and
// the STOPs apart. The destination rect is the graph's box; the renderer reads the tempo from a host callback
// (`resolveBPMGraphData()`), and hides the graph without it.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { bpmGraphColor } from './color.ts';
import { numberField } from './fields.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaBPMGraphElement {
  /** Destination id this bpmgraph targets. Same id space as `image[]` / `graph[]` / `text[]`. */
  id: BeatorajaImageId;
  /** How long the graph takes to open from the left, in ms from the scene's start. */
  delay: number;
  /** The lines' width in skin pixels. */
  lineWidth: number;
  /** The lines' colours (`0xRRGGBB`). */
  mainBPMColor: number;
  minBPMColor: number;
  maxBPMColor: number;
  otherBPMColor: number;
  stopLineColor: number;
  /** The colour of the upright line between two tempos. */
  transitionLineColor: number;
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaBPMGraphs(input: unknown): BeatorajaBPMGraphElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaBPMGraphElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaBPMGraphElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const lineWidth = Math.trunc(numberField(f, 'lineWidth', 2));
  return {
    id,
    delay: Math.max(0, numberField(f, 'delay', 0)),
    lineWidth: lineWidth > 0 ? lineWidth : 2,
    mainBPMColor: bpmGraphColor(f.mainBPMColor, 0x00ff00),
    minBPMColor: bpmGraphColor(f.minBPMColor, 0x0000ff),
    maxBPMColor: bpmGraphColor(f.maxBPMColor, 0xff0000),
    otherBPMColor: bpmGraphColor(f.otherBPMColor, 0xffff00),
    stopLineColor: bpmGraphColor(f.stopLineColor, 0xff00ff),
    transitionLineColor: bpmGraphColor(f.transitionLineColor, 0x7f7f7f),
    ifCodes: entry.ifCodes,
  };
}
