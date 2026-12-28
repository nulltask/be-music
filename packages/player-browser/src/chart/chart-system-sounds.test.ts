import { describe, expect, it } from 'vite-plus/test';
import { createEmptyJSON } from '@be-music/chart-source';
import type { BrowserAssetSource } from '../collection/types.ts';
import { chartSoundsOf, loadChartSystemSounds } from './chart-system-sounds.ts';

function source(files: Record<string, Uint8Array>): BrowserAssetSource {
  return { id: 's', kind: 'files', label: 's', files: new Map(Object.entries(files)) };
}

function chartWith(bms: Record<string, string>) {
  const chart = createEmptyJSON('bms');
  Object.assign(chart.bms, bms);
  return { chart, chartPath: 'song/chart.bmc' };
}

describe('loadChartSystemSounds', () => {
  it('reads the asked sounds next to the chart, trying the other audio extensions', async () => {
    const decide = new Uint8Array([1]);
    const loads = loadChartSystemSounds(
      chartWith({ decideFile: 'decide.wav', resultFile: 'result.wav', songSoundMode: 'MIX' }),
      source({ 'song/decide.ogg': decide }),
      ['decide', 'playStop'],
    );
    expect(loads?.mix).toBe(true);
    expect(loads?.result).toBeUndefined();
    expect(loads?.playStop).toBeUndefined();
    expect(await loads?.decide).toEqual({ bytes: decide, path: 'decide.wav' });
  });

  it('reads a missing file as none, and gives nothing for a chart without the sounds or without a source', async () => {
    const loads = loadChartSystemSounds(chartWith({ playStopFile: 'stop.wav' }), source({}), ['playStop']);
    expect(await loads?.playStop).toBeUndefined();
    expect(loadChartSystemSounds(chartWith({}), source({}), ['decide'])).toBeUndefined();
    expect(loadChartSystemSounds(chartWith({ decideFile: 'd.wav' }), undefined, ['decide'])).toBeUndefined();
    expect(chartSoundsOf(undefined)).toEqual({});
  });
});
