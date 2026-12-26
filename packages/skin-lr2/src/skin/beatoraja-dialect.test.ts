import { describe, expect, it } from 'vite-plus/test';
import {
  parseBeatorajaDigitColumns,
  parseBeatorajaGauge,
  resolveBeatorajaComboAlignment,
  resolveBeatorajaDigits,
  resolveBeatorajaGauge,
} from './beatoraja-dialect.ts';
import type { SourceRect } from './parse-context.ts';

const NO_COLUMNS = { zeroPadding: undefined, space: 0 };
const sheet = (divx: number, divy = 1) => ({ divx, divy });

describe('parseBeatorajaDigitColumns', () => {
  it('reads the columns after the digits, and tells a blank zeropadding from 0', () => {
    const row = (tail: string) => `#SRC_NUMBER,0,0,0,0,240,10,24,1,0,0,71,0,4${tail}`.split(',');
    expect(parseBeatorajaDigitColumns(row(',1,-3'))).toEqual({ zeroPadding: 1, space: -3 });
    expect(parseBeatorajaDigitColumns(row(',0'))).toEqual({ zeroPadding: 0, space: 0 });
    expect(parseBeatorajaDigitColumns(row(','))).toEqual(NO_COLUMNS);
    expect(parseBeatorajaDigitColumns(row(''))).toEqual(NO_COLUMNS);
  });
});

describe('resolveBeatorajaDigits', () => {
  it('cuts a number sheet into sets of 24, 10 or 11 cells', () => {
    expect(resolveBeatorajaDigits('number', sheet(10), 4, NO_COLUMNS)).toEqual({
      setSize: 10,
      signed: false,
      places: 4,
      zeroPadding: 0,
      space: 0,
    });
    expect(resolveBeatorajaDigits('number', sheet(11, 2), 4, NO_COLUMNS)).toMatchObject({
      setSize: 11,
      zeroPadding: 2,
    });
    expect(resolveBeatorajaDigits('number', sheet(5), 4, NO_COLUMNS)).toBeUndefined();
  });

  it('gives the sign of a 24-cell sheet a place of its own, padded as the number says', () => {
    expect(resolveBeatorajaDigits('number', sheet(12, 2), 3, NO_COLUMNS)).toEqual({
      setSize: 24,
      signed: true,
      places: 4,
      zeroPadding: 2,
      space: 0,
    });
    expect(resolveBeatorajaDigits('number', sheet(24), 3, { zeroPadding: 1, space: 2 })).toMatchObject({
      zeroPadding: 1,
      space: 2,
    });
    expect(resolveBeatorajaDigits('bar-level', sheet(24), 3, { zeroPadding: 1, space: 0 })).toMatchObject({
      zeroPadding: 0,
    });
  });

  it('takes each row of a combo sheet as a set', () => {
    expect(resolveBeatorajaDigits('combo', sheet(12, 2), 4, NO_COLUMNS)).toMatchObject({
      setSize: 12,
      signed: false,
      places: 4,
      zeroPadding: 0,
    });
    expect(resolveBeatorajaDigits('combo', sheet(10, 11), 4, NO_COLUMNS)).toMatchObject({ zeroPadding: 2 });
    expect(resolveBeatorajaDigits('combo', sheet(5, 2), 4, NO_COLUMNS)).toBeUndefined();
  });
});

describe('resolveBeatorajaComboAlignment', () => {
  it('centres a combo aligned left, and keeps the others', () => {
    expect(resolveBeatorajaComboAlignment('left')).toBe('center');
    expect(resolveBeatorajaComboAlignment('center')).toBe('center');
    expect(resolveBeatorajaComboAlignment('right')).toBe('right');
  });
});

describe('beatoraja gauges', () => {
  const gaugeOf = (columns: string, divx: number, ex = false) => {
    const row = `#SRC_GROOVEGAUGE,0,0,0,0,100,10,${divx},1,0,0,${columns}`.split(',');
    return parseBeatorajaGauge(row, { divx, divy: 1 } as SourceRect, ex);
  };

  it('reads the parts and the animation after the step', () => {
    expect(gaugeOf('9,0,24,1,2,50', 4)).toMatchObject({
      index: 0,
      addX: 9,
      addY: 0,
      parts: 24,
      type: 1,
      range: 2,
      cycleMs: 50,
      ex: false,
      destinations: [],
    });
  });

  it('has 50 parts without the column, or 24 on a 9-key skin', () => {
    expect(resolveBeatorajaGauge(gaugeOf('9,0', 4), false)).toMatchObject({
      parts: 50,
      type: 0,
      range: 3,
      cycleMs: 33,
    });
    expect(resolveBeatorajaGauge(gaugeOf('9,0', 4), true)).toMatchObject({ parts: 24, type: 0, range: 0, cycleMs: 33 });
    expect(resolveBeatorajaGauge(gaugeOf('9,0,10,2,1,80', 4), true)).toMatchObject({
      parts: 10,
      type: 2,
      range: 1,
      cycleMs: 80,
    });
  });

  it('shows the same four cells for every gauge, the last lit part like the lit ones', () => {
    const gauge = resolveBeatorajaGauge(gaugeOf('9,0', 8), false);
    expect(gauge?.frameCells).toBe(4);
    expect(gauge?.nodes).toHaveLength(36);
    expect(gauge?.nodes.slice(0, 6)).toEqual([0, 1, 2, 3, 0, 1]);
    expect(gauge?.nodes.slice(30)).toEqual([0, 1, 2, 3, 0, 1]);
  });

  it('gives the EX-HARD and HAZARD gauges of an _EX sheet cells of their own', () => {
    const gauge = resolveBeatorajaGauge(gaugeOf('9,0', 8, true), false);
    expect(gauge?.frameCells).toBe(8);
    expect(gauge?.nodes.slice(18, 24)).toEqual([0, 1, 2, 3, 0, 1]);
    expect(gauge?.nodes.slice(24, 30)).toEqual([4, 5, 6, 7, 4, 5]);
  });

  it('takes the last lit part of a flickering gauge from the cells after the others', () => {
    expect(resolveBeatorajaGauge(gaugeOf('9,0,50,3,0,33', 6), false)?.nodes.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    const ex = resolveBeatorajaGauge(gaugeOf('9,0,50,3,0,33', 12, true), false);
    expect(ex?.frameCells).toBe(12);
    expect(ex?.nodes.slice(18, 24)).toEqual([0, 1, 2, 3, 8, 9]);
    expect(ex?.nodes.slice(24, 30)).toEqual([4, 5, 6, 7, 10, 11]);
    // Not a multiple of six: the plain sheet.
    expect(resolveBeatorajaGauge(gaugeOf('9,0,50,3,0,33', 4), false)?.frameCells).toBe(4);
  });

  it('has nothing to draw from a sheet of less than a frame', () => {
    expect(resolveBeatorajaGauge(gaugeOf('9,0', 2), false)).toBeUndefined();
    expect(resolveBeatorajaGauge(gaugeOf('9,0', 4, true), false)).toBeUndefined();
  });
});
