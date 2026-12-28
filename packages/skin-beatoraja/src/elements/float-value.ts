// Strict-typed normalization for beatoraja `floatvalue[]` declarations (audit 3.5).
//
// `floatvalue` is the decimal-number cousin of `value[]` — same digit-strip cell layout, but
// the rendered number includes a decimal point. The result screen authors these for BPM
// (`123.4`), accuracy percentages (`98.76 %`), average timing deltas (`+5.23 ms`), etc. The
// integer / fractional digit counts are configured separately via `iketa` / `fketa`, and
// `gain` lets authors apply a runtime multiplier (e.g. `gain = 0.01` to convert a 100x op to
// the displayed percentage).
//
// Composer below mirrors beatoraja's `SkinNumber` draw path for floats: integer half (right-
// aligned to its digit count) + dot cell + fractional half (left-aligned, zero-padded). How
// many cells the strip has in all tells which of them is the dot ({@link floatDigitSheet}).

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import {
  beatorajaDigitCellCount,
  beatorajaDigitCellRect,
  beatorajaDigitFrameAt,
  countHiddenCells,
  type BeatorajaDigitSheet,
} from './digit-sheet.ts';
import { integerPropertyField, numberArrayField, numberField, positiveIntField, sourceIdValueField } from './fields.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';
import type { BeatorajaIntegerPropertyRef, BeatorajaValueDigitCell } from './value.ts';

export interface BeatorajaFloatValueElement {
  /** Element id; `destination[]` references this. Same id space as `image[]` / `value[]`. */
  id: BeatorajaImageId;
  /** `source[].id` reference. Numeric and symbolic string ids are both valid. */
  src: BeatorajaSkinSourceId;
  /** Source-strip rect. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Cell grid. The cells count row by row; how many there are tells their layout. */
  divx: number;
  divy: number;
  /** Integer-portion digit count (whole number to the LEFT of the decimal point). */
  iketa: number;
  /** Fractional-portion digit count (digits to the RIGHT of the decimal point). */
  fketa: number;
  /**
   * Runtime value multiplier. Beatoraja stores it as float; common values: `1.0` (default —
   * no scaling), `0.01` (display a 100x op as a percentage), `0.001` (millisecond → second).
   */
  gain: number;
  /**
   * `true` gives the number a slot for its sign, which only a strip in frames of 26 cells has a picture of.
   */
  isSignvisible: boolean;
  /** Inter-digit gap, same as `value[].space`. */
  space: number;
  /** Padding mode for the integer half (10-cell strip path). Same semantics as `value.padding`. */
  padding: number;
  /** Padding mode for the 24-cell signed dual-strip path. Same semantics as `value.zeropadding`. */
  zeropadding: number;
  /** Alignment hint, same numeric semantics as `value.align` (0=right, 1=left, 2=center). */
  align: number;
  /**
   * Per-digit secondary offset ids — same semantics as `BeatorajaValueElement.offsets`.
   * Mirrors upstream `SkinNumber.draw()` `+ offsets[j].x` per-slot term. Empty for the
   * common case; default skin doesn't use it.
   */
  offsets: ReadonlyArray<number>;
  /** Op-code reference for the dynamic numeric value. `0` = no ref. */
  ref: number;
  /** Optional `value` FloatProperty. Beatoraja evaluates this instead of `ref` when authored. */
  valueProperty?: BeatorajaIntegerPropertyRef;
  /**
   * Animation cycle in milliseconds — same semantics as {@link BeatorajaValueElement.cycle}.
   * Mirrors upstream `SkinNumber`'s `cycle` argument piped to `SkinSourceImageSet`. When
   * `cycle > 0` the strip goes through its frames once in that time; `0` keeps the first.
   */
  cycle: number;
  /** `if` codes that gate visibility (from `if`/`values` flattening). */
  ifCodes: ReadonlyArray<number>;
}

/**
 * Normalize a permissive `floatvalue[]` array into typed entries. Same shape as
 * `normalizeBeatorajaValues` but emits `BeatorajaFloatValueElement` records — the float-value
 * renderer can pick them up without de-duplicating against the integer-only path.
 */
export function normalizeBeatorajaFloatValues(input: unknown): BeatorajaFloatValueElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaFloatValueElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaFloatValueElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const valueProperty = integerPropertyField(f.value);
  return {
    id,
    src: sourceIdValueField(f.src, -1),
    x: numberField(f, 'x', 0),
    y: numberField(f, 'y', 0),
    w: numberField(f, 'w', 0),
    h: numberField(f, 'h', 0),
    divx: positiveIntField(f, 'divx', 1),
    divy: positiveIntField(f, 'divy', 1),
    iketa: numberField(f, 'iketa', 0),
    fketa: numberField(f, 'fketa', 0),
    gain: numberField(f, 'gain', 1),
    isSignvisible: f.isSignvisible === true,
    space: numberField(f, 'space', 0),
    padding: numberField(f, 'padding', 0),
    zeropadding: numberField(f, 'zeropadding', 0),
    align: numberField(f, 'align', 0),
    offsets: numberArrayField(f, 'offset'),
    ref: numberField(f, 'ref', 0),
    ...(valueProperty !== undefined ? { valueProperty } : {}),
    cycle: numberField(f, 'cycle', 0),
    ifCodes: entry.ifCodes,
  };
}

/** A `floatvalue[]` strip's layout. */
interface FloatDigitSheet extends BeatorajaDigitSheet {
  /** Whether a frame has a cell for the sign, {@link SIGNSYMBOL}. */
  readonly signed?: true;
  /** Whether a frame lacks {@link REVERSEZERO}: a zero stands in for it and the decimal point is cell 10. */
  readonly short?: true;
}

const FLOAT_SHEETS: ReadonlyArray<Omit<FloatDigitSheet, 'frames'>> = [
  { size: 26, negative: 13, signed: true },
  { size: 24, negative: 12 },
  { size: 22, negative: 11, short: true },
  { size: 12 },
  { size: 11, short: true },
];

/** The first layout whose frames the cells fill (`JsonSkinObjectLoader`), else as many frames of 12 as they make. */
function floatDigitSheet(element: Pick<BeatorajaFloatValueElement, 'divx' | 'divy'>): FloatDigitSheet {
  const cells = beatorajaDigitCellCount(element);
  const sheet = FLOAT_SHEETS.find(({ size }) => cells % size === 0) ?? { size: 12 };
  return { ...sheet, frames: Math.floor(cells / sheet.size) };
}

// ─── FloatFormatter cell-glyph constants ────────────────────────────────────────────────────
// Mirror `FloatFormatter.java:21-23` cell index conventions. Used as the digit values written
// into the formatter's `digits[]` array, then read back as cell indices on the source strip.
const SIGNSYMBOL = 12; // sign cell ("+" / "-").
const DECIMALPOINT = 11; // decimal-point cell.
const REVERSEZERO = 10; // "back zero" cell (used when zeropadding=2 on fractional zeros).
const KETAMAX = 8; // max combined int+frac digit count per `FloatFormatter.java:19`.

/**
 * Compose a float number into per-slot cell descriptors for the renderer.
 *
 * Audit A-1 / A-2 / B-2 (2024-12) re-aligned this to upstream's `FloatFormatter.java` +
 * `SkinFloat.java:177-199` logic. The previous TS impl had three bugs:
 *
 *   - **Slot order reversed**: emitted leading blanks at low j with visible content at high j,
 *     while upstream emits visible content at low j with TRAILING nulls at high j (when the
 *     authored iketa exceeds the value's natural int width).
 *   - **Shift sign**: applied `- shift` to slot x, but `SkinFloat.draw()` uses `+ shift`.
 *   - **Align convention**: treated `align=0=RIGHT / 1=LEFT / 2=CENTER` (matching SkinNumber), but
 *     `SkinFloat.java:60-62` documents `0=LEFT / 1=RIGHT / 2=CENTER` (the OPPOSITE for 0/1).
 *
 * The three bugs together meant skins authoring `floatvalue[]` with explicit `align` rendered
 * with the WRONG flush direction, while the natural `align=0` default rendered with the
 * intended visible content but on the wrong side of the dst rect.
 *
 * ─── Algorithm (mirrors `FloatFormatter.calcuateAndGetDigits()`) ────────────────────────────
 *
 * 1. Apply `gain` to value (`SkinFloat.java:148`: `var v = value * gain;`).
 * 2. Compute `iketa, fketa, sign, length` per `FloatFormatter.java:55-71`. `length = sign +
 *    iketa + fketa + (fketa != 0 ? 1 : 0)`. The digits[] array has `length + 1` entries
 *    initialized to -1; entries 1..length map to currentImages[0..length-1] in `SkinFloat`.
 * 3. RTL walk from `nowketa = base + fketa + (fketa>0?1:0)` down to `sign`. Per iteration:
 *    write the current digit (or REVERSEZERO when zeropadding=2 and fval=0), advance fcnt and
 *    fval. When fcnt drops to 0, write DECIMALPOINT one slot to the left.
 * 4. Post-walk: if `nowketa == 1`, write SIGNSYMBOL (signed positive) or the final digit.
 * 5. Slots with `digits[i] == -1` map to `hidden: true` (= upstream's null currentImages).
 *
 * Cell index translation (per `JSONSkinObjectLoader.java:173-300`), by the strip's layout ({@link floatDigitSheet}):
 *   - 0..9 → digit cells in active half.
 *   - 10 (REVERSEZERO) → cell 10 of active half, or cell 0 in frames of 22 and 11, which have none.
 *   - 11 (DECIMALPOINT) → cell 11 of active half, or cell 10 in those.
 *   - 12 (SIGNSYMBOL) → cell 12 of active half (only frames of 26 have it).
 *
 * Frames of 26, 24 and 22 cells have a half for a negative value behind the one for the others.
 *
 * `gain` is applied before formatting (`displayValue = value * gain`). Skins authoring
 * `gain = 0.01` get percentage display (raw 9876 → 98.76); `gain = 1` is the pass-through
 * default.
 */
export function composeBeatorajaFloatValueCells(
  element: BeatorajaFloatValueElement,
  value: number,
  /**
   * The frame of the strip's animation the digits come from ({@link floatValueFrameAt}), kept within those it has.
   */
  frameIndex: number = 0,
): BeatorajaValueDigitCell[] {
  // Apply `value * gain` per `SkinFloat.java:148`.
  const gain = Number.isFinite(element.gain) ? element.gain : 1;
  const rawValue = Number.isFinite(value) ? value * gain : 0;
  const isNegative = rawValue < 0;
  const absValue = Math.abs(rawValue);

  const sheet = floatDigitSheet(element);
  const { sign, iketa, fketa, length } = floatSlots(element, sheet);
  const zeropadding = element.zeropadding >= 2 ? 2 : element.zeropadding >= 1 ? 1 : 0;
  const activeHalfOffset = isNegative ? (sheet.negative ?? 0) : 0;

  // ─── Run FloatFormatter.calcuateAndGetDigits (`FloatFormatter.java:73-128`) ──────────────
  const digits = Array.from({ length: length + 1 }, () => -1);
  if (length === 0) {
    // Degenerate config — no slots to fill.
    return [];
  }
  if (iketa === 0 && fketa === 0 && sign === 1) {
    // Sign-only mode (`FloatFormatter.java:78-81`).
    digits[1] = SIGNSYMBOL;
  } else {
    const isSign = sign === 1 && absValue < Math.pow(10, iketa);
    let base = sign + iketa;
    if (zeropadding === 0) {
      // `FloatFormatter.java:85-88` — base contracts to the natural int width when
      // zeropadding=0, leaving trailing slots null.
      const ival = Math.trunc(absValue);
      base = Math.min(iketa, Math.floor(Math.log10(ival !== 0 ? ival : 1)) + 1) + sign;
    }
    let fval = Math.trunc(absValue * Math.pow(10, fketa));
    let nowketa = iketa === 0 ? fketa + sign + 1 : base + fketa + (fketa !== 0 ? 1 : 0);
    let fcnt = fketa;
    while (nowketa > sign) {
      if (fcnt > -1) {
        digits[nowketa] = fval % 10;
      } else {
        digits[nowketa] = fval === 0 && zeropadding === 2 ? REVERSEZERO : fval % 10;
      }
      fcnt -= 1;
      if (fcnt === 0) {
        nowketa -= 1;
        digits[nowketa] = DECIMALPOINT;
      }
      fval = Math.floor(fval / 10);
      nowketa -= 1;
    }
    if (nowketa === 1) {
      digits[1] = isSign ? SIGNSYMBOL : fval % 10;
    }
    if (iketa === 0 && sign === 1) {
      digits[1] = SIGNSYMBOL;
    }
  }

  // ─── Map digits[1..length] to cells[0..length-1] (`SkinFloat.java:177-184`) ──────────────
  return digits.slice(1).map((digit) => {
    const hidden = digit === -1 || sheet.frames === 0;
    const inHalf = sheet.short !== true ? digit : digit === REVERSEZERO ? 0 : digit === DECIMALPOINT ? 10 : digit;
    const cell = hidden ? -1 : inHalf + activeHalfOffset;
    return { ...beatorajaDigitCellRect(element, sheet, frameIndex, Math.max(0, cell)), cell, hidden };
  });
}

/** The frame of a `floatvalue[]` strip's animation at `elapsedMs`; {@link beatorajaDigitFrameAt} over its own layout. */
export function floatValueFrameAt(element: BeatorajaFloatValueElement, elapsedMs: number): number {
  return element.cycle <= 0 ? 0 : beatorajaDigitFrameAt(floatDigitSheet(element), element.cycle, elapsedMs);
}

/**
 * Total slot count for {@link composeBeatorajaFloatValueCells}. The renderer pre-allocates one
 * sprite per slot at build time before any value resolves, so it needs the count without
 * actually formatting a value.
 */
export function beatorajaFloatValueSlotCount(element: BeatorajaFloatValueElement): number {
  return floatSlots(element, floatDigitSheet(element)).length;
}

/** The slots of the sign, the whole part and the fraction, as the constructor of `FloatFormatter` settles them. */
function floatSlots(
  element: BeatorajaFloatValueElement,
  sheet: FloatDigitSheet,
): { readonly sign: 0 | 1; readonly iketa: number; readonly fketa: number; readonly length: number } {
  const sign = element.isSignvisible && sheet.signed === true ? 1 : 0;
  let iketa = Math.max(0, Math.trunc(element.iketa));
  let fketa = Math.max(0, Math.trunc(element.fketa));
  if (iketa + fketa >= KETAMAX) {
    fketa = Math.min(fketa, KETAMAX);
    iketa = KETAMAX - fketa;
  }
  return { sign, iketa, fketa, length: sign + iketa + fketa + (fketa !== 0 ? 1 : 0) };
}

/**
 * Compute the horizontal pixel shift to apply across every digit slot to honor
 * `element.align` for floatvalue rendering. Mirrors `SkinFloat.java:186`:
 *
 *     shift = align == 0 ? 0
 *           : align == 1 ? (region.width + space) * shiftbase
 *           : (region.width + space) * 0.5f * shiftbase;
 *
 * Where `shiftbase` is the count of `null` slots (= trailing-null int positions when
 * iketa exceeds the value's natural width). Per `SkinFloat.java:60-62` the align values
 * are `0=LEFT`, `1=RIGHT`, `2=CENTER` — the OPPOSITE of `SkinNumber`'s
 * `0=RIGHT, 1=LEFT, 2=CENTER` convention. The previous TS impl wrongly mirrored
 * SkinNumber's mapping for floatvalue.
 *
 * The renderer ADDS this value to each slot's x per `SkinFloat.java:193, 195`'s
 * `region.x + (region.width + space) * j + shift + offsets[j].x`. (SkinNumber subtracts
 * the shift; the two element types differ on this point because their slot orders are
 * mirror images of each other — SkinNumber puts visible content at HIGH j and nulls at
 * LOW j, SkinFloat the opposite.)
 *
 * Returns `0` for `align = 0` (LEFT-flush, the default — visible content sits at the
 * dst rect's LEFT edge naturally, no shift needed). Also returns 0 when the value
 * renders without trailing nulls (= `shiftbase = 0`).
 */
export function composeBeatorajaFloatValueShift(
  element: BeatorajaFloatValueElement,
  value: number,
  slotWidth: number,
  /** The cells of `value`, for a renderer that keeps them from the frame the value changed in. */
  cells?: ReturnType<typeof composeBeatorajaFloatValueCells>,
): number {
  if (element.align !== 1 && element.align !== 2) return 0;
  const shiftbase = countHiddenCells(cells ?? composeBeatorajaFloatValueCells(element, value));
  if (shiftbase === 0) return 0;
  const space = Number.isFinite(element.space) ? element.space : 0;
  const baseShift = shiftbase * (slotWidth + space);
  return element.align === 1 ? baseShift : baseShift * 0.5;
}
