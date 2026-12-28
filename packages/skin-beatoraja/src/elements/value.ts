// Strict-typed normalization for beatoraja `value[]` entries.
//
// `value[]` declares numeric readouts that share the source-cropping shape with `image[]` (`src`, `x`,
// `y`, `w`, `h`, `divx` / `divy` cell grid) but additionally carry `digit` / `padding` / `align` fields
// describing how the dynamic number is composed onto the rendered rect.
//
// Example (`play24.json`):
//
//   { id: 400, src: 5, x: 0, y: 0, w: 240, h: 24, divx: 10, digit: 4, ref: 91 }
//
// Reads as: "render a 4-digit number in source 5 (number strip with cells 0..9 across 240×24); the
// value to display is prop.lua num code 91 (`minbpm`)". The renderer:
//
//   1. Resolves `ref` → current numeric value (via the adapter's prop.lua-num map).
//   2. Stringifies to base 10 with `digit` digits (right-aligned, `padding` controls fill character).
//   3. Crops one cell per digit from the source strip and lays them side-by-side across the
//      destination rect.
//
// How many cells the strip has in all tells what they are: frames of 24 (digits, blank and sign, for a positive and a
// negative number), of 10 (digits only) or of 11 (digits and blank). See `digit-sheet.ts`.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import {
  beatorajaDigitCellCount,
  beatorajaDigitCellRect,
  beatorajaDigitFrameAt,
  countHiddenCells,
  type BeatorajaDigitSheet,
} from './digit-sheet.ts';
import { integerPropertyField, numberArrayField, numberField, positiveIntField, sourceIdField } from './fields.ts';
import type { BeatorajaLuaFunctionValue } from '../lua.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';

export type BeatorajaIntegerPropertyRef = number | BeatorajaLuaFunctionValue;

export interface BeatorajaValueElement {
  /** Element id; `destination[]` references this. */
  id: BeatorajaImageId;
  /** `source[].id` reference. Numeric and symbolic string ids are both valid. */
  src: BeatorajaSkinSourceId;
  /** Source rect — full strip including every digit cell. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Cell grid. The cells count row by row; how many there are tells their layout. */
  divx: number;
  divy: number;
  /** Number of digits to display. A value without one (`0`) shows nothing. */
  digit: number;
  /**
   * What fills the leading slots of a strip in frames of 10 cells: `0` hides them, `1` shows zeros (`00008722`). In
   * frames of 11 they show the blank, cell 10, whatever this says; frames of 24 go by {@link zeropadding}.
   */
  padding: number;
  /**
   * What fills the leading slots of a strip in frames of 24 cells: `1` the zero, `2` the blank (cell 10), with the sign
   * in the leftmost slot; otherwise the sign stands before the first digit and the slots left of it are hidden.
   */
  zeropadding: number;
  /**
   * Inter-digit pixel gap. Mirrors {@code SkinNumber.space} — added to each slot's width
   * when computing horizontal positions, so digit `j` sits at
   * `region.x + (region.width + space) * j - shift`. Most skins author `0`; some banner
   * fonts use small positive values to match the source font's natural spacing.
   */
  space: number;
  /** Source-strip cell-selection ref; resolves through the prop.lua num table. */
  ref: number;
  /** Optional `value` IntegerProperty. Beatoraja evaluates this instead of `ref` when authored. */
  valueProperty?: BeatorajaIntegerPropertyRef;
  /**
   * Horizontal alignment of the digit row within `dst.w * digit` (the strip's full visual width).
   * Mirrors beatoraja's {@code SkinNumber.align}:
   *
   * - `0` — RIGHT (no shift; leading blank / zero / hidden slots stay on the LEFT, the actual
   *   significant digits land on the right side of the strip). This is what most authors use for
   *   score / combo / ms readouts.
   * - `1` — LEFT. The whole digit row is shifted leftward by `shiftbase * (slotWidth + space)`,
   *   where `shiftbase` is the number of leading non-significant slots (`digit - usedDigits -
   *   signCount`). Visually: leading blanks slide off the left edge of the rect, the actual
   *   digits flush against the rect's left edge.
   * - `2` — CENTER. Same shift formula but halved, so the digits sit centered in the rect.
   *
   * The earlier comment incorrectly described `0 = right, 1 = center, 2 = left` (mirrored from
   * an LR2 convention); beatoraja's renderer uses the layout above. The renderer applies the
   * shift via `composeBeatorajaValueShift` rather than the composer, since the leading-slot
   * count depends on the runtime value, not the static cell layout.
   */
  align: number;
  /**
   * Per-digit secondary offset ids — one offset id per slot. Mirrors upstream's
   * `SkinNumber.draw()` `+ offsets[j].x / offsets[j].y` term: each digit slot j adds
   * `(offset.x, offset.y)` from its authored offset id (resolved via the host's
   * `resolveOffset`). Authored as `value[].offset = [10, 20, 30, ...]` (parallel array
   * with one id per slot up to {@link digit}); slots without a corresponding entry get
   * no per-digit offset.
   *
   * Empty (= `[]`) when the author didn't author per-digit offsets, which is the common
   * case. Default skin / GdbG / ModernChic don't currently use this — the field is
   * preserved for community skins that author per-digit chrome positioning.
   */
  offsets: ReadonlyArray<number>;
  /**
   * Animation cycle in milliseconds — mirrors upstream `SkinNumber`'s `cycle` field which is
   * passed straight to `SkinSourceImageSet(image, timer, cycle)` (`SkinNumber.java:73`): the
   * strip goes through its frames once in that time. `0` (default) keeps the first one.
   *
   * Used by ModernChic's `judgen-*` combo digits (cycle=80/120, divy=2/3) so the digits cycle
   * through the strip's vertically-stacked color frames in sync with the matching judge-text
   * animation. Without honoring this, every digit always painted from row 0 — visually a
   * single-color readout where upstream cycles through 2-3 colors.
   */
  cycle: number;
  /** Op-codes that gate visibility (from `if`/`values` flattening). */
  ifCodes: ReadonlyArray<number>;
}

/**
 * Normalize a permissive `value[]` array into typed entries. Drops entries without a usable id (those
 * couldn't be referenced from `destination[]` anyway).
 */
export function normalizeBeatorajaValues(input: unknown): BeatorajaValueElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaValueElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaValueElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const digit = Math.max(0, Math.trunc(numberField(f, 'digit', 0)));
  const valueProperty = integerPropertyField(f.value);
  return {
    id,
    src: sourceIdField(f, 'src', -1),
    x: numberField(f, 'x', 0),
    y: numberField(f, 'y', 0),
    w: numberField(f, 'w', 0),
    h: numberField(f, 'h', 0),
    divx: positiveIntField(f, 'divx', 1),
    divy: positiveIntField(f, 'divy', 1),
    digit,
    padding: numberField(f, 'padding', 0),
    zeropadding: numberField(f, 'zeropadding', 0),
    space: numberField(f, 'space', 0),
    ref: numberField(f, 'ref', 0),
    ...(valueProperty !== undefined ? { valueProperty } : {}),
    align: numberField(f, 'align', 0),
    offsets: numberArrayField(f, 'offset'),
    cycle: numberField(f, 'cycle', 0),
    ifCodes: entry.ifCodes,
  };
}

export interface BeatorajaValueDigitCell {
  /** Source-rect coordinates for this digit's cell. Ignored when {@link hidden} is `true`. */
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Cell index inside the frame. `-1` when the slot has no glyph to display (only
   * possible when {@link hidden} is `true`).
   */
  cell: number;
  /**
   * `true` for leading slots that should NOT paint anything — e.g. `value = 0` rendered into a 4-digit
   * `padding = 0` slot of a `divx = 10` strip (digits-only, no blank cell). The renderer hides the
   * matching sprite so the slot is visually empty rather than filled with a stray "9" cell.
   */
  hidden: boolean;
}

/**
 * Compose a numeric value into per-digit cells. Returns `keta` entries laid out left-to-right
 * (slot index 0 = leftmost, slot index keta-1 = rightmost = least-significant digit).
 *
 * Mirrors `SkinNumber.prepare()` (`SkinNumber.java:161-184`) — a right-to-left walk consuming
 * one digit per step, with branching on `(mimage != null, zeropadding)`. Audit A-3 (2024-12)
 * re-aligned the 24-cell branch to use `value.zeropadding` (NOT `value.padding`) and emit the
 * sign cell at the leftmost slot when `zeropadding > 0`, matching upstream's
 * `if (mimage != null && zeropadding > 0)` branch.
 *
 * ─── Pad-mode dispatch (per `JSONSkinObjectLoader.java:103-167`) ────────────────────────────
 * By the frames the strip's cells make ({@link valueDigitSheet}):
 *   - **24-cell**: SkinNumber's `zeropadding` param ← `value.zeropadding`.
 *   - **11-cell**: forced to `2` (blank pad).
 *   - **10-cell**: SkinNumber's `zeropadding` param ← `value.padding`.
 *
 * ─── Per-slot logic (per `SkinNumber.java:161-184`) ──────────────────────────────────────────
 * Walk j from `keta-1` to `0`, decrementing `value` by `value /= 10` each step:
 *
 *   1. **24-cell with zp > 0** (`mimage != null && zeropadding > 0`):
 *      - `j == 0`: cell 11 (sign cell of active half — 11 for positive, 23 for negative).
 *      - `value > 0 || j == keta-1`: digit cell `value % 10` in active half.
 *      - else: pad cell — `10` (blank, `zp == 2`) or `0` (zero, `zp == 1`) in active half.
 *
 *   2. **24-cell with zp == 0** OR **single-strip**:
 *      - `value > 0 || j == keta-1`: digit cell `value % 10` in active half.
 *      - else if `zp == 2`: pad cell `10` (blank).
 *      - else if `zp == 1`: pad cell `0` (zero).
 *      - else (`zp == 0`):
 *        - 24-cell only: place sign cell `11` to the LEFT of leftmost non-null slot (chained
 *          from `currentImages[j+1] != image[11] && != null` upstream).
 *        - single-strip: hidden (= upstream's `null` slot).
 *
 * Negative values: `value = Math.abs(value)` BEFORE the loop (`SkinNumber.java:160`), and the
 * active "half" picks `mimage` instead of `image` for 24-cell mode. Single-strip with
 * `mimage == null` renders negatives identically to their absolute value (no sign).
 */
export function composeBeatorajaValueCells(
  element: BeatorajaValueElement,
  value: number,
  /**
   * The frame of the strip's animation the digits come from ({@link valueFrameAt}), kept within those it has.
   */
  frameIndex: number = 0,
): BeatorajaValueDigitCell[] {
  const keta = Math.max(0, Math.trunc(element.digit));
  const sheet = valueDigitSheet(element);
  const isSignedDualStrip = sheet.negative !== undefined;
  // The per-half cell count (12 for 24-cell, the whole frame otherwise).
  const halfDivx = sheet.negative ?? sheet.size;

  // Pad-mode dispatch (mirrors `JSONSkinObjectLoader.java:103-167`).
  let zeropaddingMode: number;
  if (isSignedDualStrip) {
    zeropaddingMode = Math.trunc(element.zeropadding);
  } else if (halfDivx === 11) {
    zeropaddingMode = 2; // upstream forces zp=2 for 11-cell (`d > 10 ? 2 : value.padding`).
  } else {
    zeropaddingMode = Math.trunc(element.padding);
  }

  // Sign-cell index inside a half. Upstream uses `image[11]` regardless of the half's actual
  // size; for our typical 12-cell half that lands on cell 11 (the conventional sign glyph).
  // For 11-cell or 10-cell single-strip this index doesn't get used (single-strip with
  // `mimage == null` never emits a sign cell).
  const signCellInHalf = 11;

  const safeValue = Number.isFinite(value) ? Math.trunc(value) : 0;
  const isNegative = safeValue < 0;
  // Active half offset for cell-index translation (24-cell only; single-strip ignores).
  const activeHalfOffset = isSignedDualStrip && isNegative ? halfDivx : 0;
  let absValue = Math.abs(safeValue);

  type Slot = { cell: number; hidden: boolean };
  const slots: Slot[] = Array.from({ length: keta }, () => ({ cell: 0, hidden: true }));

  // RTL walk — mirrors SkinNumber.java:161 `for (int j = currentImages.length - 1; j >= 0; j--)`.
  for (let j = keta - 1; j >= 0 && sheet.frames > 0; j -= 1) {
    if (isSignedDualStrip && zeropaddingMode > 0) {
      // ─ 24-cell-with-zp branch (`SkinNumber.java:162-169`) ─
      if (j === 0) {
        // Leftmost slot is ALWAYS the sign cell when zp > 0 in dual-strip mode.
        slots[j] = { cell: signCellInHalf + activeHalfOffset, hidden: false };
      } else if (absValue > 0 || j === keta - 1) {
        const digit = absValue % 10;
        slots[j] = { cell: digit + activeHalfOffset, hidden: false };
        absValue = Math.floor(absValue / 10);
      } else {
        const padCell = zeropaddingMode === 2 ? 10 : 0;
        slots[j] = { cell: padCell + activeHalfOffset, hidden: false };
      }
    } else {
      // ─ Catch-all branch (`SkinNumber.java:170-176`) ─
      if (absValue > 0 || j === keta - 1) {
        const digit = absValue % 10;
        slots[j] = { cell: digit + activeHalfOffset, hidden: false };
        absValue = Math.floor(absValue / 10);
      } else if (zeropaddingMode === 2) {
        // Blank pad — cell 10 in the active half. A 10-cell frame has none, which `padding = 2`
        // would crash upstream on; it shows its last cell here.
        const cellIdx = halfDivx >= 11 ? 10 : halfDivx - 1;
        slots[j] = { cell: cellIdx + activeHalfOffset, hidden: false };
      } else if (zeropaddingMode === 1) {
        // Zero pad — cell 0 in active half.
        slots[j] = { cell: 0 + activeHalfOffset, hidden: false };
      } else if (isSignedDualStrip) {
        // 24-cell with zp == 0: place sign cell to the LEFT of the leftmost non-null slot,
        // hide everything else. Mirrors upstream's `mimage != null && currentImages[j+1] !=
        // image[11] && currentImages[j+1] != null ? image[11] : null` chain — the loop walks
        // RTL, so `slots[j+1]` is the slot we just filled.
        const next = slots[j + 1];
        const signCellAbsolute = signCellInHalf + activeHalfOffset;
        if (next !== undefined && !next.hidden && next.cell !== signCellAbsolute) {
          slots[j] = { cell: signCellAbsolute, hidden: false };
        } else {
          slots[j] = { cell: 0, hidden: true };
        }
      } else {
        // Single-strip with zp == 0: leading slots are HIDDEN (upstream's `null` branch).
        slots[j] = { cell: 0, hidden: true };
      }
    }
  }

  return slots.map((slot) => ({
    ...beatorajaDigitCellRect(element, sheet, frameIndex, slot.cell),
    cell: slot.hidden ? -1 : slot.cell,
    hidden: slot.hidden,
  }));
}

/** The layout of a `value[]` strip: frames of 24 cells, else of 10, else of 11 (`JsonSkinObjectLoader`). */
function valueDigitSheet(element: Pick<BeatorajaValueElement, 'divx' | 'divy'>): BeatorajaDigitSheet {
  const cells = beatorajaDigitCellCount(element);
  if (cells % 24 === 0) return { size: 24, frames: cells / 24, negative: 12 };
  const size = cells % 10 === 0 ? 10 : 11;
  return { size, frames: Math.floor(cells / size) };
}

/** The frame of a `value[]` strip's animation at `elapsedMs`; {@link beatorajaDigitFrameAt} over its own layout. */
export function valueFrameAt(element: BeatorajaValueElement, elapsedMs: number): number {
  return element.cycle <= 0 ? 0 : beatorajaDigitFrameAt(valueDigitSheet(element), element.cycle, elapsedMs);
}

/**
 * Compute the horizontal pixel shift to apply across every digit slot to honor `element.align`.
 * Mirrors `SkinNumber.prepare()` (`SkinNumber.java:185-186`):
 *
 *     length = (region.width + space) * (currentImages.length - shiftbase);
 *     shift = align == 0 ? 0
 *           : align == 1 ? (region.width + space) * shiftbase
 *           : (region.width + space) * 0.5f * shiftbase;
 *
 * Where `shiftbase` is the count of `null` slots (= leading non-significant slots that the
 * renderer SKIPS, leaving them blank in screen coords). Audit A-3 (2024-12) re-derives
 * shiftbase from {@link composeBeatorajaValueCells}'s `hidden` flag instead of the previous
 * "digit length minus significant digits" estimate, so the dispatch matches upstream's
 * 4-branch logic in `SkinNumber.java:161-184` (especially the 24-cell with zeropadding=0
 * case where the sign cell occupies a slot the previous estimate counted as null).
 *
 * `slotWidth` is the rendered width of one digit cell (typically `dst.w` since beatoraja
 * authors set `dst.w` to the per-digit slot width). The element's `space` (inter-digit gap)
 * is added to slotWidth to match upstream's `(region.width + space) * shiftbase` formula.
 * The renderer subtracts the returned shift from each slot's `x` coordinate, so positive
 * values shift the whole row LEFT (= `align == 1`, LEFT-flush) or HALF-LEFT (= `align == 2`,
 * CENTER).
 */
export function composeBeatorajaValueShift(
  element: BeatorajaValueElement,
  value: number,
  slotWidth: number,
  /** The cells of `value`, for a renderer that keeps them from the frame the value changed in. */
  cells?: ReadonlyArray<Pick<BeatorajaValueDigitCell, 'hidden'>>,
): number {
  if (element.align !== 1 && element.align !== 2) return 0;
  const shiftbase = countHiddenCells(cells ?? composeBeatorajaValueCells(element, value));
  if (shiftbase === 0) return 0;
  const space = Number.isFinite(element.space) ? element.space : 0;
  const baseShift = shiftbase * (slotWidth + space);
  return element.align === 1 ? baseShift : baseShift * 0.5;
}
