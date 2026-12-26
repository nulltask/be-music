// Strict-typed normalization for beatoraja `graph[]` declarations.
//
// Beatoraja `graph` elements are scaling-bar overlays — a sub-rect of a source image that grows /
// shrinks based on a runtime numeric value. The classic example is a lifebar that fills upward
// as the gauge climbs, or a chart-progress indicator that creeps left-to-right as the song plays.
//
// Each entry pairs:
//
//   - `id` — destination id (matches `destination[].id`, same namespace as `image[]` / `value[]` /
//     `text[]`)
//   - `src` — source image index (matches `source[].id`, NOT `image[].src`)
//   - `(x, y, w, h)` — source-rect crop inside that source image
//   - `type` — what runtime value drives the bar (listed below), or a folder's distribution
//   - `divx` / `divy` / `timer` / `cycle` — the source rect's cells and their animation, as on `image[]`
//   - `isRefNum` / `min` / `max` — `type` is a number's id then, rated between the bounds
//   - `angle` — fill direction. **Upstream `SkinGraph.java:99-106` recognizes only TWO values:**
//
//         if (direction == 1) { /* vertical: scale region.height by value */ }
//         else                 { /* horizontal: scale region.width by value */ }
//
//     `JSONSkin.Graph.angle` defaults to `1` (`JSONSkin.java:226`), so a skin that omits the
//     field gets VERTICAL fill. The previous TS impl borrowed SkinSlider's 4-direction codes
//     (0:up / 1:right / 2:down / 3:left), which both inverted the default (we treated 1 as
//     'right') AND added 'left' / 'down' modes that don't exist in upstream — every gauge bar
//     in the reference theme that didn't author `angle` rendered horizontally instead of
//     filling upward.
//
//     Audit A-5 / B-3 (2024-12) re-aligned to upstream's 2-value semantics: any `angle == 1`
//     (or omitted) → 'vertical'; anything else → 'horizontal'. SkinSlider keeps its own
//     4-direction code (see `elements/slider.ts`); the two element types share a JSON
//     field name but NOT the value space.
//
// `type` codes (`FloatPropertyFactory.RateType`, which `slider[]` reads too):
//
//   - `1` — place in the select list; `4` / `5` — lane covers; `17` / `18` / `19` — volumes
//   - `6` / `101` — song progress; `102` — load progress
//   - `103`, `105`-`109` — the focused chart's level, for any difficulty or for one
//   - `110` / `111` — score rate over all notes / over the notes judged so far
//   - `112` / `113` — the best score's rate now / at the end; `114` / `115` — the target's
//   - `140`-`145` — PERFECT to POOR and max combo over the notes; `147` — the best score's rate
//   - `-1` / any other negative — the focused folder's clear lamps / ranks (`SkinDistributionGraph`)

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { floatPropertyField, numberField, sourceIdField } from './fields.ts';
import {
  rateBoundsField,
  sourceAnimationFields,
  type BeatorajaRateBounds,
  type BeatorajaSourceAnimation,
} from './rate-source.ts';
import type { BeatorajaLuaFunctionValue } from '../lua.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';

export type BeatorajaFloatPropertyRef = number | BeatorajaLuaFunctionValue;

/**
 * Direction the bar fills toward as `value` rises from 0 to 1.
 *
 * - `'vertical'` — fill grows UPWARD from the dst rect's bottom edge (= upstream `direction == 1`).
 *   The bottom `value*height` portion of the source paints into the bottom `value*height` of
 *   the dst rect.
 * - `'horizontal'` — fill grows RIGHTWARD from the dst rect's left edge (upstream catch-all).
 *
 * Upstream `SkinGraph.java:99-106` only recognises these two cases — `'left'` / `'down'` /
 * tilted directions are NOT supported.
 */
export type BeatorajaGraphFillDirection = 'vertical' | 'horizontal';

/** What a distribution graph counts over the focused folder's charts: clear lamps (11 bands) or ranks (28). */
export type BeatorajaDistributionKind = 'lamp' | 'rank';

export interface BeatorajaGraphElement extends BeatorajaSourceAnimation {
  /** Destination id this graph targets. Same id space as `image[]` / `value[]` / `text[]`. */
  id: BeatorajaImageId;
  /** `source[].id` reference this graph crops out of. Numeric and symbolic string ids are both valid. */
  src: BeatorajaSkinSourceId;
  /** Source-rect crop. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** What drives the bar: a code of the file header, or a number's id with {@link numberBounds}. */
  type: number;
  /** Set with `isRefNum`: the bounds the number `type` names is rated between. */
  numberBounds?: BeatorajaRateBounds;
  /** Set for a negative `type`: the graph is a folder's distribution, its cells dealt out over the bands. */
  distribution?: BeatorajaDistributionKind;
  /** Optional `value` FloatProperty. Beatoraja evaluates this instead of `type` when authored. */
  valueProperty?: BeatorajaFloatPropertyRef;
  /** Fill direction. Defaults to `'vertical'`, as `JsonSkin.Graph.angle` is 1. */
  angle: BeatorajaGraphFillDirection;
  /** `if` codes that gate visibility (AND-merged with the destination's `op[]`). */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaGraphs(input: unknown): BeatorajaGraphElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaGraphElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaGraphElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const valueProperty = floatPropertyField(f.value);
  const numberBounds = rateBoundsField(f);
  const type = numberField(f, 'type', 0);
  return {
    id,
    src: sourceIdField(f, 'src', 0),
    x: numberField(f, 'x', 0),
    y: numberField(f, 'y', 0),
    w: numberField(f, 'w', 0),
    h: numberField(f, 'h', 0),
    ...sourceAnimationFields(f),
    type,
    ...(numberBounds !== undefined ? { numberBounds } : {}),
    ...(type < 0 ? { distribution: type === -1 ? 'lamp' : 'rank' } : {}),
    ...(valueProperty !== undefined ? { valueProperty } : {}),
    angle: angleField(f.angle),
    ifCodes: entry.ifCodes,
  };
}

function angleField(value: unknown): BeatorajaGraphFillDirection {
  // Mirror upstream `SkinGraph.java:99-106`: ONLY `direction == 1` triggers the vertical
  // branch; everything else (including 0, 2, 3, missing) falls into the horizontal catch-all.
  // `JSONSkin.Graph.angle` defaults to 1 (`JSONSkin.java:226`), so an omitted `angle` field
  // resolves to vertical here too.
  if (typeof value === 'number' && value === 1) return 'vertical';
  if (value === undefined) return 'vertical'; // JSONSkin default = 1 = vertical.
  return 'horizontal';
}
