// Strict-typed normalization for beatoraja `bpmgraph[]` declarations.
//
// `bpmgraph` is one of beatoraja's specialized chart-data graphs. Unlike `graph[]` (which scales
// a sub-rect of a source image by a 0..1 ratio), bpmgraph plots the chart's BPM × SCROLL as steps
// across a destination box. The X axis spans the chart from start to end; the Y axis is the ratio
// to the main BPM on a log scale, from 1/8 at the bottom to 8 at the top. Authors typically point
// this at a destination that occupies a strip on the play / decide / result screen so the player
// can eyeball where the heavy soflan sections live.
//
// The declaration shape is just `{ id }` — no `src`, no `(x,y,w,h)` (the dst rect carries the
// box), no `type` (BPM is the only data source). The renderer pulls the graph from a host callback
// (`resolveBPMGraphData()`); without that callback the graph hides itself.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import type { BeatorajaImageId } from './image.ts';

export interface BeatorajaBPMGraphElement {
  /** Destination id this bpmgraph targets. Same id space as `image[]` / `graph[]` / `text[]`. */
  id: BeatorajaImageId;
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
  return { id, ifCodes: entry.ifCodes };
}
