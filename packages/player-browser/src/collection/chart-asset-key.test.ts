import { describe, expect, it } from 'vite-plus/test';
import { chartAssetKey } from './chart-asset-key.ts';

const chart = (chartPath: string, sourceId = 'src') => ({ sourceId, chartPath });

describe('chartAssetKey', () => {
  it('is the same for the charts of one folder naming one file, whatever the case or separator', () => {
    expect(chartAssetKey(chart('Songs/Track/normal.bms'), 'banner.png')).toBe(
      chartAssetKey(chart('Songs/Track/hyper.bms'), 'BANNER.PNG'),
    );
    expect(chartAssetKey(chart('Songs\\Track\\a.bms'), 'img\\banner.png')).toBe(
      chartAssetKey(chart('songs/track/b.bme'), 'img/banner.png'),
    );
  });

  it('differs by source, folder, path and prefix', () => {
    const base = chartAssetKey(chart('Songs/Track/a.bms'), 'preview.ogg');
    expect(chartAssetKey(chart('Songs/Track/a.bms', 'other'), 'preview.ogg')).not.toBe(base);
    expect(chartAssetKey(chart('Songs/Other/a.bms'), 'preview.ogg')).not.toBe(base);
    expect(chartAssetKey(chart('Songs/Track/a.bms'), 'preview2.ogg')).not.toBe(base);
    expect(chartAssetKey(chart('Songs/Track/a.bms'), 'preview.ogg', 'wav/')).not.toBe(base);
  });

  it('has no key for a missing or blank path', () => {
    expect(chartAssetKey(chart('a.bms'), undefined)).toBeUndefined();
    expect(chartAssetKey(chart('a.bms'), '  ')).toBeUndefined();
    expect(chartAssetKey(chart('a.bms'), 'banner.png')).toBeDefined();
  });
});
