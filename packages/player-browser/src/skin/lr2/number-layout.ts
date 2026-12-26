import type { LR2BeatorajaDigits, LR2NumberAlignment } from '@be-music/skin-lr2';

/** What {@link layoutLR2Number} lays out: a value on a `#SRC_NUMBER` sheet. */
export interface LR2NumberLayoutInput {
  value: number;
  /** The cells of the sheet: `divx × divy`. */
  cells: number;
  /** The `keta` column: how many characters the number takes. */
  digits: number;
  alignment: LR2NumberAlignment;
  /** The sheet's animation: how long one round of its digit sets takes, and how long it has run. */
  cycleMs: number;
  elapsedMs: number;
}

export interface LR2NumberLayout {
  /** The cell of each character from the left, `undefined` where nothing is drawn. */
  cells: ReadonlyArray<number | undefined>;
  /** Where the first character stands, in characters (with the space after each) from the destination's `x`. */
  offset: number;
}

/**
 * Lays a number out as LR2 does (OpenLR2 `AddDrawingBuffer_Numbers`), or `undefined` when it draws nothing: a field of no
 * digits, a sheet whose cells are no multiple of 10, 11 or 24, or a negative number on a sheet without signs.
 *
 * - **10 cells**: the digits 0-9. A place without a digit stays empty.
 * - **11 cells**: the digits and a blank (10) that fills the places without one.
 * - **24 cells**: the digits, blank and plus sign (0-11), then the same with a minus sign for negative numbers (12-23).
 *   The sign always comes first, ahead of the field.
 *
 * A sheet with several sets of cells cycles through the sets over `cycleMs`. The right alignment keeps the last places
 * of a number longer than its field, the others the first; the centre alignment shifts by half the empty places.
 */
export function layoutLR2Number(input: LR2NumberLayoutInput): LR2NumberLayout | undefined {
  const { cells, digits, alignment } = input;
  const value = Math.trunc(input.value);
  const setSize = resolveNumberSetSize(cells);
  if (setSize === undefined || digits <= 0) return undefined;
  const signed = setSize === 24;
  if (value < 0 && !signed) return undefined;

  const text = Math.abs(value).toString();
  const field =
    alignment === 'right' ? text.padStart(10).slice(-digits) : text.padEnd(text.length + 10).slice(0, digits);
  const set = resolveNumberSet(cells, setSize, input.cycleMs, input.elapsedMs);
  // Only a sheet of one signed set has its negative digits in the second half.
  const digitBase = set + (value < 0 && cells === 24 ? 12 : 0);
  const laidOut: (number | undefined)[] = signed ? [set + (value < 0 ? 23 : 11)] : [];
  for (const character of field) {
    if (character !== ' ') laidOut.push(digitBase + Number(character));
    else laidOut.push(setSize === 10 ? undefined : digitBase + 10);
  }
  return {
    cells: laidOut,
    offset: alignment === 'center' ? Math.max(0, digits - text.length) * 0.5 : 0,
  };
}

/** What {@link layoutBeatorajaNumber} lays out: a value on a digit sheet of beatoraja's LR2 CSV dialect. */
export interface BeatorajaNumberLayoutInput extends Omit<LR2NumberLayoutInput, 'digits'> {
  layout: LR2BeatorajaDigits;
}

const BLANK_CELL = 10;
const SIGN_CELL = 11;
/** Where the cells for negative numbers start in a signed set. */
const NEGATIVE_CELLS = 12;

/**
 * Lays a number out as beatoraja does (`SkinNumber`), or `undefined` for a field of no places or a sheet of less than one
 * set. The digits stand at the right of the field and `zeroPadding` says what fills the places before them. The sign of
 * a signed sheet takes the first place of a padded field, and stands right before the digits of any other. A number
 * longer than its field keeps its last digits, and one without a sign shows as positive.
 *
 * Only empty places move the number: all of them for the left alignment, half of them for the centre one.
 */
export function layoutBeatorajaNumber(input: BeatorajaNumberLayoutInput): LR2NumberLayout | undefined {
  const { setSize, signed, places, zeroPadding } = input.layout;
  if (places <= 0 || setSize <= 0 || input.cells < setSize) return undefined;
  const set = resolveNumberSet(input.cells, setSize, input.cycleMs, input.elapsedMs);
  const base = set + (signed && input.value < 0 ? NEGATIVE_CELLS : 0);
  const padded = signed && zeroPadding > 0;
  const field: (number | undefined)[] = Array.from({ length: places });
  let rest = Math.abs(Math.trunc(input.value));
  let empty = 0;
  for (let place = places - 1; place >= 0; place -= 1) {
    const next = field[place + 1];
    let cell: number | undefined;
    if (padded && place === 0) cell = SIGN_CELL;
    else if (rest > 0 || place === places - 1) cell = rest % 10;
    else if (zeroPadding === 2) cell = BLANK_CELL;
    else if (zeroPadding === 1 || padded) cell = 0;
    else if (signed && next !== undefined && next !== base + SIGN_CELL) cell = SIGN_CELL;
    if (cell === undefined) empty += 1;
    field[place] = cell === undefined ? undefined : base + cell;
    rest = Math.trunc(rest / 10);
  }
  return { cells: field, offset: emptyPlaceShift(input.alignment, empty) };
}

function emptyPlaceShift(alignment: LR2NumberAlignment, empty: number): number {
  if (alignment === 'right' || empty === 0) return 0;
  return alignment === 'left' ? -empty : -empty / 2;
}

/** The cells of one set of digits on the sheet. LR2 tries 10, 11 and 24 in turn and keeps the last that divides it. */
function resolveNumberSetSize(cells: number): 10 | 11 | 24 | undefined {
  if (cells <= 0) return undefined;
  if (cells % 24 === 0) return 24;
  if (cells % 11 === 0) return 11;
  if (cells % 10 === 0) return 10;
  return undefined;
}

function resolveNumberSet(cells: number, setSize: number, cycleMs: number, elapsedMs: number): number {
  if (cycleMs <= 0 || elapsedMs < 0) return 0;
  const sets = Math.trunc(cells / setSize);
  return Math.trunc((sets * (Math.trunc(elapsedMs) % cycleMs)) / cycleMs) * setSize;
}
