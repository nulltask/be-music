import { describe, expect, test } from 'vite-plus/test';
import { createEmptyJSON } from '../../chart-source/src/index.ts';
import { parseBMS } from '@be-music/chart-parser/core';
import {
  DEFAULT_LANDMINE_DAMAGE,
  resolveChart,
  resolveChartLongNoteMode,
  resolveLandmineDamage,
  resolveLandmineDamageBase,
} from './index.ts';

describe('note rules', () => {
  test('resolveChartLongNoteMode reads #LNMODE and bmson ln_type, defaulting to LN', () => {
    const bms = createEmptyJSON('bms');
    expect(resolveChartLongNoteMode(bms)).toBe(1);
    bms.metadata.lnMode = 3;
    expect(resolveChartLongNoteMode(bms)).toBe(3);
    const bmson = createEmptyJSON('bmson');
    bmson.metadata.lnMode = 2;
    expect(resolveChartLongNoteMode(bmson)).toBe(2);
    bmson.metadata.lnMode = 7;
    expect(resolveChartLongNoteMode(bmson)).toBe(1);
  });

  test('resolveLandmineDamage reads a BMS value as a base-36 percentage', () => {
    expect(resolveLandmineDamage({ value: '0A' })).toBe(10);
    expect(resolveLandmineDamage({ value: 'ZZ' })).toBe(1295);
    expect(resolveLandmineDamage({ value: '00' })).toBe(DEFAULT_LANDMINE_DAMAGE);
    // Case does not count under #BASE 62 either.
    expect(resolveLandmineDamage({ value: '0a' }, 62)).toBe(10);
    expect(resolveLandmineDamage({ value: 'az' }, 62)).toBe(10 * 36 + 35);
    expect(resolveLandmineDamage({ value: '0!' }, 62)).toBe(DEFAULT_LANDMINE_DAMAGE);
  });

  test('resolveLandmineDamage reads a value in base 62, case kept, when asked to', () => {
    expect(resolveLandmineDamage({ value: '0A' }, 62, 'bms', 62)).toBe(10);
    expect(resolveLandmineDamage({ value: '10' }, 62, 'bms', 62)).toBe(62);
    expect(resolveLandmineDamage({ value: 'az' }, 62, 'bms', 62)).toBe(36 * 62 + 61);
    expect(resolveLandmineDamage({ value: '00' }, 62, 'bms', 62)).toBe(DEFAULT_LANDMINE_DAMAGE);
    expect(resolveLandmineDamage({ value: '0A' }, 62, 'bmson', 62)).toBe(0);
  });

  test('resolveLandmineDamageBase is 62 for a .bmd chart only', () => {
    expect(resolveLandmineDamageBase(parseBMS('#00111:01', { bmd: true }))).toBe(62);
    expect(resolveLandmineDamageBase(parseBMS('#BASE 62\n#00111:01'))).toBe(36);
    expect(resolveLandmineDamageBase(createEmptyJSON('bms'))).toBe(36);
  });

  test("a .bmd chart's mines deal their damage read in base 62; a #BASE 62 chart's in base 36", () => {
    const damages = (text: string, bmd: boolean) =>
      resolveChart(parseBMS(text, { bmd })).mines.map((note) => note.damage);
    expect(damages('#001D1:10', true)).toEqual([62]);
    expect(damages('#BASE 62\n#001D1:10', false)).toEqual([36]);
    expect(damages('#BASE 62\n#001D1:0a', false)).toEqual([10]);
  });

  test('resolveLandmineDamage prefers bmson damage and never reads a bmson WAV slot as damage', () => {
    expect(resolveLandmineDamage({ value: '0A', bmson: { damage: 0 } }, 36, 'bmson')).toBe(0);
    expect(resolveLandmineDamage({ value: '0A', bmson: { damage: 25 } }, 36, 'bms')).toBe(25);
    expect(resolveLandmineDamage({ value: '0A' }, 36, 'bmson')).toBe(0);
  });
});
