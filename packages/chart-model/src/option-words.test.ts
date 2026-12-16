import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { compileChartOptions } from './chart-option-program.ts';
import { compileChartPlayOptions } from './chart-play-options.ts';
import { createChartFingerprintDocument } from './fingerprint.ts';
import { parseOptionWordDeclaration, resolveOptionWordFlags } from './option-words.ts';
import { resolveChart } from './resolved-chart.ts';

function chart(...options: string[]) {
  const json = createEmptyJSON('bms');
  json.bms.options = options;
  json.bms.option = options.at(-1);
  return json;
}

describe('KaleidBeat #OPTION words', () => {
  test('words are read in any case, separated by whitespace or commas', () => {
    expect(parseOptionWordDeclaration('CONSTANT')).toEqual({ words: ['CONSTANT'], unknown: [] });
    expect(parseOptionWordDeclaration('forecast, DisplayInvisible\tSTRICTMINE forecast')).toEqual({
      words: ['FORECAST', 'DISPLAYINVISIBLE', 'STRICTMINE'],
      unknown: [],
    });
    expect(parseOptionWordDeclaration('display_invisible Strict-Mine')).toEqual({
      words: ['DISPLAYINVISIBLE', 'STRICTMINE'],
      unknown: [],
    });
    expect(parseOptionWordDeclaration('CONSTANT WHATEVER')).toEqual({
      words: ['CONSTANT'],
      unknown: ['WHATEVER'],
    });
  });

  test('a line with no known word, or with a source prefix, is not a KaleidBeat declaration', () => {
    expect(parseOptionWordDeclaration('')).toBeUndefined();
    expect(parseOptionWordDeclaration('WHATEVER')).toBeUndefined();
    expect(parseOptionWordDeclaration('774:RANDOM_MIRROR')).toBeUndefined();
    expect(parseOptionWordDeclaration('774:CONSTANT')).toBeUndefined();
    expect(parseOptionWordDeclaration('charatbeatHDX:LONGMODE 1')).toBeUndefined();
  });

  test('the declared words of a chart add up over its #OPTION lines', () => {
    expect(resolveOptionWordFlags(chart())).toEqual({
      constant: false,
      forecast: false,
      displayInvisible: false,
      strictMine: false,
    });
    expect(resolveOptionWordFlags(chart('CONSTANT', '774:RANDOM_MIRROR', 'forecast strictmine'))).toEqual({
      constant: true,
      forecast: true,
      displayInvisible: false,
      strictMine: true,
    });
    // The bmson parser keeps a chart's `info.options` as one declaration; other formats declare none.
    const bmson = chart('CONSTANT');
    bmson.sourceFormat = 'bmson';
    expect(resolveOptionWordFlags(bmson).constant).toBe(true);
    const lrx = chart('CONSTANT');
    lrx.sourceFormat = 'lrx';
    expect(resolveOptionWordFlags(lrx).constant).toBe(false);
  });

  test('STRICTMINE is a gameplay option of the chart and leaves the nanasigroove ones alone', () => {
    expect(compileChartPlayOptions({ initial: ['STRICTMINE'] })).toEqual({ version: 1, options: { strictMine: true } });
    expect(compileChartPlayOptions({ initial: ['774:RANDOM_MIRROR', 'constant StrictMine', '774:CRAZY_OFF'] })).toEqual(
      {
        version: 1,
        options: { random: 'MIRROR', strictMine: true },
      },
    );
    expect(compileChartPlayOptions({ initial: ['CONSTANT FORECAST'] }).options).toEqual({});
  });

  test('STRICTMINE is part of the fingerprint; the display words are not', () => {
    const plain = createChartFingerprintDocument(chart(), { chartPath: undefined });
    const display = createChartFingerprintDocument(chart('CONSTANT FORECAST DISPLAYINVISIBLE'), {
      chartPath: undefined,
    });
    const strict = createChartFingerprintDocument(chart('STRICTMINE'), { chartPath: undefined });
    expect(display).toEqual(plain);
    expect(strict).toEqual({ ...plain, playOptions: { strictMine: true } });
  });

  test('known words are not diagnosed; an unknown word on the line is, and a timed use is initial-only', () => {
    const compiled = compileChartOptions({ initial: ['CONSTANT', 'STRICTMINE', 'FORECAST WHATEVER'], cues: [] });
    expect(compiled.program.initial).toEqual({});
    expect(compiled.diagnostics).toEqual([{ code: 'unsupported-option', declaration: 'FORECAST WHATEVER' }]);
    expect(
      compileChartOptions({ initial: [], cues: [{ key: '01', seconds: 1, declaration: 'CONSTANT' }] }).diagnostics,
    ).toEqual([{ code: 'initial-only-option', declaration: 'CONSTANT', key: '01', seconds: 1 }]);
    expect(resolveChart(chart('CONSTANT', 'DISPLAYINVISIBLE')).diagnostics.map((entry) => entry.code)).not.toContain(
      'unsupported-option',
    );
  });
});
