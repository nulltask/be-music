import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { libraryChartFingerprint, seedPlaceholderChartFingerprint } from './library-chart-fingerprint.ts';

describe('libraryChartFingerprint', () => {
  test('fingerprints a read chart from its content and path', () => {
    const chart = parseBMS('#BPM 150\n#00111:01010101\n');
    expect(libraryChartFingerprint({ chart, chartPath: 'song/a.bms' })).toBe(
      computeChartFingerprint(chart, { chartPath: 'song/a.bms' }),
    );
    // The path's extension is a lane-mode input, so another path is worked out again.
    expect(libraryChartFingerprint({ chart, chartPath: 'song/a.pms' })).toBe(
      computeChartFingerprint(chart, { chartPath: 'song/a.pms' }),
    );
  });

  test('names a placeholder by the fingerprint its catalog states, never by its empty content', () => {
    const placeholder = createEmptyJSON('bms');
    placeholder.metadata.bpm = 150;
    seedPlaceholderChartFingerprint(placeholder, 'bmfp0:catalog');
    expect(libraryChartFingerprint({ chart: placeholder, chartPath: 'song/a.bms' })).toBe('bmfp0:catalog');
  });

  test('follows a library chart whose placeholder is replaced by the chart read', () => {
    const placeholder = createEmptyJSON('bms');
    seedPlaceholderChartFingerprint(placeholder, 'bmfp0:catalog');
    const entry = { chart: placeholder, chartPath: 'release/song/a.bms' };
    expect(libraryChartFingerprint(entry)).toBe('bmfp0:catalog');
    const read = parseBMS('#BPM 150\n#00111:01010101\n');
    Object.assign(entry, { chart: read });
    expect(libraryChartFingerprint(entry)).toBe(computeChartFingerprint(read, { chartPath: entry.chartPath }));
  });
});
