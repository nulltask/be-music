// Strict-typed normalization for beatoraja `slider[]` declarations.
//
// A `slider` is a sprite that translates along a direction within its destination box, driven by a
// runtime value in `[0, 1]`. The classic example is a lanecover line that the player drags up /
// down — the dst rect anchors the bar's home position, the `(x, y, w, h)` defines a sub-rect of the
// source image to paint, and `range` × the value determines how far the sprite slides along
// `angle`. The cells of the sub-rect animate as an `image[]` entry's do. Type values mirror upstream
// `SkinProperty.SLIDER_*` (sparse enum); any `graph[]` type works as well, both reading `RateType`:
//
//   - `type = 1`: SLIDER_MUSICSELECT_POSITION — select-scene scroll position
//   - `type = 4`: SLIDER_LANECOVER — 1P lanecover height (`num.lanecover1 = 14`)
//   - `type = 5`: SLIDER_LANECOVER2 — 2P lanecover
//   - `type = 6`: SLIDER_MUSIC_PROGRESS — playback progress during the song
//   - `type = 7`: SLIDER_SKINSELECT_POSITION — skin-select scroll position
//   - `type = 17 / 18 / 19`: master / key / BGM volume
//
// HISPEED / LIFT / HIDDEN are NOT slider types in upstream — those values are surfaced via
// `value[]` digit displays (e.g. `num.hispeed = 310`), not slider indicators.
//
// With `isRefNum`, `type` is a number's id instead, rated between `min` and `max`.
//
// The declaration pattern is identical to `graph[]` plus the `range` field and what a drag sets: the rate `type` names,
// unless the skin turns `changeable` off, or with a `value` of its own its `event` (`JsonSkinObjectLoader`).
//
// Direction codes (0=up, 1=right, 2=down, 3=left) are sourced from `SkinSlider.java` line 26.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { floatPropertyField, numberField, sourceIdField } from './fields.ts';
import {
  rateBoundsField,
  sourceAnimationFields,
  type BeatorajaRateBounds,
  type BeatorajaSourceAnimation,
} from './rate-source.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';
import type { BeatorajaFloatPropertyRef } from './graph.ts';

/** Direction the slider sprite translates as `value` rises from 0 to 1. */
export type BeatorajaSliderDirection = 'right' | 'up' | 'left' | 'down';

export interface BeatorajaSliderElement extends BeatorajaSourceAnimation {
  /** Destination id this slider targets. Same id space as `image[]` / `value[]` / `text[]` / `graph[]`. */
  id: BeatorajaImageId;
  /** `source[].id` reference. Numeric and symbolic string ids are both valid. */
  src: BeatorajaSkinSourceId;
  /** Source-rect crop. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Direction the sprite translates along. */
  angle: BeatorajaSliderDirection;
  /** Maximum translation distance in skin-pixel units (sprite slides `value * range` along `angle`). */
  range: number;
  /** Runtime value-source code. Renderer resolves it via the host's `resolveSliderValue` callback. */
  type: number;
  /** Set with `isRefNum`: the bounds the number `type` names is rated between. */
  numberBounds?: BeatorajaRateBounds;
  /** Optional `value` FloatProperty. Beatoraja evaluates this instead of `type` when authored. */
  valueProperty?: BeatorajaFloatPropertyRef;
  /**
   * What a drag along the slider sets, from 0 to 1 (`SkinSlider.writer`): a rate by its id, or a Lua function called
   * with the value. Absent on a slider that only shows its value. Few rates can be set, which is the host's to know.
   */
  writer?: BeatorajaFloatPropertyRef;
  /** `if` codes that gate visibility. */
  ifCodes: ReadonlyArray<number>;
}

export function normalizeBeatorajaSliders(input: unknown): BeatorajaSliderElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaSliderElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaSliderElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const valueProperty = floatPropertyField(f.value);
  const numberBounds = rateBoundsField(f);
  const type = numberField(f, 'type', 0);
  // A number has no writer, and a `value` has the one the skin gives beside it.
  const own = numberBounds === undefined && f.changeable !== false ? type : undefined;
  const writer = valueProperty !== undefined ? floatPropertyField(f.event) : own;
  return {
    id,
    src: sourceIdField(f, 'src', 0),
    x: numberField(f, 'x', 0),
    y: numberField(f, 'y', 0),
    w: numberField(f, 'w', 0),
    h: numberField(f, 'h', 0),
    ...sourceAnimationFields(f),
    angle: angleField(f.angle),
    range: numberField(f, 'range', 0),
    type,
    ...(numberBounds !== undefined ? { numberBounds } : {}),
    ...(valueProperty !== undefined ? { valueProperty } : {}),
    ...(writer !== undefined ? { writer } : {}),
    ifCodes: entry.ifCodes,
  };
}

function angleField(value: unknown): BeatorajaSliderDirection {
  // `SkinSlider.java` line 26: `0=up, 1=right, 2=down, 3=left`, and `JsonSkin.Slider.angle` starts at 0. The `draw()`
  // math adds to y for direction 0, which is upward in libGDX's Y-up space; dst rects are flipped on the way to Pixi,
  // so the names here say how it looks on screen. Any other code leaves the slider at rest there; none is used.
  switch (value) {
    case 1:
      return 'right';
    case 2:
      return 'down';
    case 3:
      return 'left';
    default:
      return 'up';
  }
}
