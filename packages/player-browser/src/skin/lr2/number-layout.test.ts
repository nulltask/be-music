import { describe, expect, test } from 'vite-plus/test';
import type { LR2BeatorajaDigits } from '@be-music/skin-lr2';
import {
  layoutBeatorajaNumber,
  layoutLR2Number,
  type BeatorajaNumberLayoutInput,
  type LR2NumberLayoutInput,
} from './number-layout.ts';

function layout(overrides: Partial<LR2NumberLayoutInput>) {
  return layoutLR2Number({
    value: 0,
    cells: 11,
    digits: 4,
    alignment: 'right',
    cycleMs: 0,
    elapsedMs: 0,
    ...overrides,
  });
}

describe('layoutLR2Number', () => {
  test('leaves the places without a digit empty on a 10-cell sheet and fills them on an 11-cell one', () => {
    expect(layout({ value: 27, cells: 10 })?.cells).toEqual([undefined, undefined, 2, 7]);
    expect(layout({ value: 27, cells: 11 })?.cells).toEqual([10, 10, 2, 7]);
  });

  test('draws a sign first on a 24-cell sheet, and the digits of its half', () => {
    expect(layout({ value: 27, cells: 24, digits: 3 })?.cells).toEqual([11, 10, 2, 7]);
    expect(layout({ value: -27, cells: 24, digits: 3 })?.cells).toEqual([23, 22, 14, 19]);
    expect(layout({ value: 0, cells: 24, digits: 2 })?.cells).toEqual([11, 10, 0]);
  });

  test('draws nothing for a negative number without a signed sheet, a field of no digits, or an unknown sheet', () => {
    expect(layout({ value: -1, cells: 11 })).toBeUndefined();
    expect(layout({ value: 1, digits: 0 })).toBeUndefined();
    expect(layout({ value: 1, cells: 12 })).toBeUndefined();
  });

  test('aligns left and centre from the first digit', () => {
    expect(layout({ value: 27, cells: 10, alignment: 'left' })).toEqual({
      cells: [2, 7, undefined, undefined],
      offset: 0,
    });
    expect(layout({ value: 27, cells: 10, alignment: 'center' })?.offset).toBe(1);
    expect(layout({ value: 12_345, cells: 10, alignment: 'center' })?.offset).toBe(0);
  });

  test('cuts a number longer than its field: the last places when right-aligned, else the first', () => {
    expect(layout({ value: 12_345, cells: 10 })?.cells).toEqual([2, 3, 4, 5]);
    expect(layout({ value: 12_345, cells: 10, alignment: 'left' })?.cells).toEqual([1, 2, 3, 4]);
  });

  test('cycles through the digit sets of an animated sheet', () => {
    const at = (elapsedMs: number) => layout({ value: 7, cells: 30, digits: 1, cycleMs: 300, elapsedMs })?.cells;
    expect(at(0)).toEqual([7]);
    expect(at(100)).toEqual([17]);
    expect(at(299)).toEqual([27]);
    expect(at(300)).toEqual([7]);
  });

  test('keeps the negative half of a 24-cell sheet out of an animated one', () => {
    expect(layout({ value: -5, cells: 48, digits: 1 })?.cells).toEqual([23, 5]);
  });
});

describe('layoutBeatorajaNumber', () => {
  function beatoraja(
    value: number,
    layout: Partial<LR2BeatorajaDigits>,
    overrides: Partial<BeatorajaNumberLayoutInput> = {},
  ) {
    const digits = { setSize: 10, signed: false, places: 4, zeroPadding: 0, space: 0, ...layout };
    return layoutBeatorajaNumber({
      value,
      cells: digits.setSize,
      alignment: 'right',
      cycleMs: 0,
      elapsedMs: 0,
      layout: digits,
      ...overrides,
    });
  }

  test('stands the digits at the right and fills the places before them as the padding says', () => {
    expect(beatoraja(27, {})?.cells).toEqual([undefined, undefined, 2, 7]);
    expect(beatoraja(27, { zeroPadding: 1 })?.cells).toEqual([0, 0, 2, 7]);
    expect(beatoraja(27, { setSize: 11, zeroPadding: 2 })?.cells).toEqual([10, 10, 2, 7]);
    expect(beatoraja(0, {})?.cells).toEqual([undefined, undefined, undefined, 0]);
    expect(beatoraja(12_345, {})?.cells).toEqual([2, 3, 4, 5]);
  });

  test('puts the sign in the first place of a padded field, and right before the digits of any other', () => {
    const signed = { setSize: 24, signed: true };
    expect(beatoraja(27, { ...signed, zeroPadding: 2 })?.cells).toEqual([11, 10, 2, 7]);
    expect(beatoraja(-27, { ...signed, zeroPadding: 1 })?.cells).toEqual([23, 12, 14, 19]);
    expect(beatoraja(-7, signed)?.cells).toEqual([undefined, undefined, 23, 19]);
    expect(beatoraja(0, signed)?.cells).toEqual([undefined, undefined, 11, 0]);
  });

  test('shows a negative number without a sign as a positive one', () => {
    expect(beatoraja(-27, {})?.cells).toEqual([undefined, undefined, 2, 7]);
  });

  test('moves the number by its empty places only', () => {
    expect(beatoraja(27, {}, { alignment: 'left' })?.offset).toBe(-2);
    expect(beatoraja(7, {}, { alignment: 'center' })?.offset).toBe(-1.5);
    expect(beatoraja(27, { zeroPadding: 1 }, { alignment: 'center' })?.offset).toBe(0);
    expect(beatoraja(27, {})?.offset).toBe(0);
  });

  test('cycles through the sets of an animated sheet', () => {
    const at = (elapsedMs: number) =>
      beatoraja(7, { places: 1, setSize: 12 }, { cells: 24, cycleMs: 200, elapsedMs })?.cells;
    expect(at(0)).toEqual([7]);
    expect(at(100)).toEqual([19]);
  });

  test('draws nothing for a field of no places or a sheet of less than a set', () => {
    expect(beatoraja(7, { places: 0 })).toBeUndefined();
    expect(beatoraja(7, { setSize: 24 }, { cells: 12 })).toBeUndefined();
  });
});
