import { parseBmson, parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint } from './fingerprint.ts';
import { resolveChart } from './resolved-chart.ts';
import { countBmsonBarLines, createBmsonLinePulses, MAX_BMSON_BAR_LINES } from './bmson-bar-lines.ts';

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
