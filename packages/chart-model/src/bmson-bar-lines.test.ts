import { parseBmson, parseChart } from '@be-music/chart-parser';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint, computePlayFingerprint, createPlayFingerprintDocument } from './fingerprint.ts';
import { resolveChart } from './resolved-chart.ts';
import {
  countBmsonBarLines,
  createBmsonLinePulses,
  createPulseWalker,
  MAX_BMSON_BAR_LINES,
} from './bmson-bar-lines.ts';

const chart = (lines?: number[], resolution = 240) =>
  parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 120, resolution },
      ...(lines === undefined ? {} : { lines: lines.map((y) => ({ y })) }),
      sound_channels: [],
    }),
  );

describe('countBmsonBarLines', () => {
  test('counts the lines of a chart, and none without any', () => {
    expect(countBmsonBarLines(chart([0, 960]))).toBe(2);
    expect(countBmsonBarLines(chart())).toBe(0);
  });

  test('refuses a count that no chart has, in a document and in a chart that no parser read', () => {
    const json = chart();
    json.bmson.barLines = MAX_BMSON_BAR_LINES;
    expect(countBmsonBarLines(json)).toBe(MAX_BMSON_BAR_LINES);
    json.bmson.barLines += 1;
    for (const read of [
      () => parseChart(JSON.stringify(json), 'json'),
      () => createBmsonLinePulses(json, 240),
      () => computeChartFingerprint(json, { chartPath: undefined }),
      () => resolveChart(json).barLines,
    ])
      expect(read).toThrow('more than 100000 bar lines');
  });
});

describe('createBmsonLinePulses', () => {
  test('gives back the lines of a chart from its measures', () => {
    for (const lines of [[0], [0, 960], [0, 960, 1920, 2400, 2401, 4801], [0, 7, 1000]]) {
      const json = chart(lines);
      expect(json.bmson.barLines).toBe(lines.length);
      expect(createBmsonLinePulses(json, 240)).toEqual(lines);
    }
  });

  test('has none for a chart without lines, and for one that says it has none', () => {
    expect(chart().bmson).not.toHaveProperty('barLines');
    expect(createBmsonLinePulses(chart(), 240)).toEqual([]);
    expect(chart([]).bmson.barLines).toBe(0);
    expect(createBmsonLinePulses(chart([]), 240)).toEqual([]);
  });

  test('is at the resolution it is asked for', () => {
    expect(createBmsonLinePulses(chart([0, 480, 1440]), 480)).toEqual([0, 960, 2880]);
  });

  test('follows a measure whose length was edited', () => {
    const json = chart([0, 960, 1920]);
    json.measures = [{ index: 0, length: 0.5 }];
    expect(createBmsonLinePulses(json, 240)).toEqual([0, 480, 1440]);
  });
});

const at = (measure: number, numerator: number, denominator: number) => ({
  measure,
  position: [numerator, denominator] as [number, number],
});

describe('createPulseWalker', () => {
  test('counts 4/4 measures of a chart without measure lengths', () => {
    const walk = createPulseWalker([], 960);
    expect(walk(at(2, 1, 4), 240)).toEqual({ measure: 2, numerator: 4800, denominator: 9600 });
    expect(walk(at(2, 1, 4), 720)).toEqual({ measure: 3, numerator: 0, denominator: 9600 });
    expect(walk(at(0, 0, 1), 960 * 3 + 1)).toEqual({ measure: 3, numerator: 10, denominator: 9600 });
  });

  test('follows the lengths of the measures it passes', () => {
    const measures = [
      { index: 0, length: 0.5 },
      { index: 1, length: 1.25 },
    ];
    const walk = createPulseWalker(measures, 960);
    expect(walk(at(0, 1, 2), 240)).toEqual({ measure: 1, numerator: 0, denominator: 12_000 });
    expect(walk(at(0, 0, 1), 480 + 1200 + 96)).toEqual({ measure: 2, numerator: 960, denominator: 9600 });
  });

  test('takes an end just short of a measure for its start', () => {
    const walk = createPulseWalker([{ index: 0, length: 0.75 }], 9600);
    expect(walk(at(0, 0, 1), 7200 - 1e-4)).toEqual({ measure: 1, numerator: 0, denominator: 9600 });
  });

  test('reads the measures in any order, and the last length of a measure listed twice', () => {
    const measures = [
      { index: 5, length: 0.5 },
      { index: 2, length: 3 },
      { index: 2, length: 0.25 },
    ];
    const walk = createPulseWalker(measures, 960);
    expect(walk(at(1, 0, 1), 960 + 240 + 960 + 960 + 120)).toEqual({ measure: 5, numerator: 1200, denominator: 4800 });
    expect(walk(at(5, 1, 2), 240 + 960)).toEqual({ measure: 7, numerator: 0, denominator: 9600 });
  });

  test('finds an end a billion measures on without passing each', () => {
    const walk = createPulseWalker([{ index: 1e9, length: 0.5 }], 960);
    expect(walk(at(0, 0, 1), 960 * 1e9 + 240)).toEqual({ measure: 1e9, numerator: 2400, denominator: 4800 });
    expect(walk(at(0, 0, 1), 960 * 1e9 + 480 + 960)).toEqual({ measure: 1e9 + 2, numerator: 0, denominator: 9600 });
  });

  test('keeps the pulses of a resolution the grid does not hold', () => {
    expect(createPulseWalker([], 4 * 77)(at(0, 1, 308), 7)).toEqual({ measure: 0, numerator: 8, denominator: 308 });
  });
});

test('the end of a long note follows the measure lengths of a bmson chart without lines', () => {
  const json: BeMusicJSON = createEmptyJSON('bmson');
  json.metadata.bpm = 150;
  json.bmson.info.resolution = 240;
  json.measures = [{ index: 1, length: 0.5 }];
  json.events = [{ ...at(1, 1, 2), channel: '11', value: '01', bmson: { l: 480, c: false } }];
  const document = createPlayFingerprintDocument(json, { chartPath: undefined });
  expect(document.notes).toMatchObject([{ m: '1', p: '1/2', end: { m: '2', p: '1/4' } }]);
  // The same note written with another fraction is the same chart.
  const event = json.events[0]!;
  const rewritten = { ...json, events: [{ ...event, position: [2, 4] as [number, number] }] };
  expect(computePlayFingerprint(rewritten, { chartPath: undefined })).toBe(
    computePlayFingerprint(json, { chartPath: undefined }),
  );
});
