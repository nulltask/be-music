import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { makeChartWith } from '../../../player-scene-model/src/test-support/library.ts';
import { fallbackPreviewKey, previewFileKey } from './preview-continue.ts';

/** A chart in `track/` of a BGM hit and a keysound on `lane` (`#WAV01` `bgm`, `#WAV02` `key`). */
function entry(id: string, options: { lane?: string; key?: string; keyAt?: [number, number]; volWAV?: number } = {}) {
  const chartEntry = makeChartWith(id, 'track', { chartPath: `track/${id}.bms` }, { sourceId: 'src' });
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 120;
  chart.measures = [{ index: 0, length: 1 }];
  chart.events = [
    { measure: 0, channel: '01', position: [0, 1], value: '01' },
    { measure: 0, channel: options.lane ?? '11', position: options.keyAt ?? [1, 2], value: '02' },
  ];
  chart.resources.wav = { '01': 'bgm.ogg', '02': options.key ?? 'key.wav' };
  if (options.volWAV !== undefined) chart.bms.volWAV = options.volWAV;
  chartEntry.chart = chart;
  return chartEntry;
}

function keyOf(chartEntry: ReturnType<typeof entry>, level = 1): string | undefined {
  const chart = chartEntry.chart;
  return fallbackPreviewKey(chartEntry, resolveChart(chart).sampleTriggers, chart.resources.wav ?? {}, level);
}

describe('fallbackPreviewKey', () => {
  it('is equal for charts that sound the same, whatever lanes the notes are on', () => {
    expect(keyOf(entry('normal'))).toBe(keyOf(entry('hyper', { lane: '14' })));
    expect(keyOf(entry('normal'))).toBe(keyOf(entry('other-case', { key: 'KEY.WAV' })));
  });

  it('differs for another sound, another time or another level', () => {
    const base = keyOf(entry('normal'));
    expect(keyOf(entry('hyper', { key: 'snare.wav' }))).not.toBe(base);
    expect(keyOf(entry('hyper', { keyAt: [3, 4] }))).not.toBe(base);
    expect(keyOf(entry('hyper'), 0.5)).not.toBe(base);
  });

  it('has no key without a trigger', () => {
    expect(fallbackPreviewKey(entry('a'), [], {}, 1)).toBeUndefined();
  });
});

describe('previewFileKey', () => {
  it('is the file a #PREVIEW names, under #PATH_WAV', () => {
    const a = entry('a');
    const b = entry('b');
    expect(previewFileKey(a, 'preview.ogg')).toBe(previewFileKey(b, 'Preview.ogg'));
    b.chart.bms.pathWAV = 'wav/';
    expect(previewFileKey(b, 'preview.ogg')).not.toBe(previewFileKey(a, 'preview.ogg'));
    expect(previewFileKey(a, undefined)).toBeUndefined();
  });
});
