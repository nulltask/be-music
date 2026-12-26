import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaTimingVisualizers } from './timing-visualizer.ts';

describe('normalizeBeatorajaTimingVisualizers', () => {
  it("takes beatoraja's defaults for what a skin leaves out", () => {
    // `JsonSkin.TimingVisualizer`; the reference theme authors only `{id = "timing"}`.
    expect(normalizeBeatorajaTimingVisualizers([{ id: 'timing' }])).toEqual([
      {
        id: 'timing',
        width: 301,
        judgeWidthMillis: 150,
        lineWidth: 1,
        drawDecay: true,
        lineColor: { color: 0x00ff00, alpha: 1 },
        centerColor: { color: 0xffffff, alpha: 1 },
        judgeColors: [
          { color: 0x000088, alpha: 1 },
          { color: 0x008800, alpha: 1 },
          { color: 0x888800, alpha: 1 },
          { color: 0x880000, alpha: 1 },
          { color: 0x000000, alpha: 1 },
        ],
        ifCodes: [],
      },
    ]);
  });

  it('reads the authored sizes and colours, with their opacity', () => {
    const [element] = normalizeBeatorajaTimingVisualizers([
      {
        id: 'tv',
        width: 401,
        judgeWidthMillis: 200,
        lineWidth: 2,
        drawDecay: 0,
        lineColor: 'FFFFFF80',
        centerColor: '00ff00',
        PGColor: 'ffff00',
        GRColor: '00ffff',
        GDColor: '0000ff',
        BDColor: 'ff00ff',
        PRColor: 'ff0000',
      },
    ]);
    expect(element).toMatchObject({ width: 401, judgeWidthMillis: 200, lineWidth: 2, drawDecay: false });
    expect(element!.lineColor).toEqual({ color: 0xffffff, alpha: 128 / 255 });
    expect(element!.centerColor.color).toBe(0x00ff00);
    expect(element!.judgeColors.map(({ color }) => color)).toEqual([0xffff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xff0000]);
  });

  it('keeps the lines between 1 and 4 pixels wide', () => {
    const widths = normalizeBeatorajaTimingVisualizers([
      { id: 1, lineWidth: 0 },
      { id: 2, lineWidth: 9 },
    ]).map(({ lineWidth }) => lineWidth);
    expect(widths).toEqual([1, 4]);
  });

  it("leaves out the empty POOR's band with `transparent`", () => {
    const [element] = normalizeBeatorajaTimingVisualizers([{ id: 'tv', transparent: 1, PRColor: 'ff0000' }]);
    expect(element!.judgeColors[4]!.alpha).toBe(0);
  });

  it('honors lowercase colour keys', () => {
    const [element] = normalizeBeatorajaTimingVisualizers([{ id: 'tv', pgColor: 'aabbcc' }]);
    expect(element!.judgeColors[0]!.color).toBe(0xaabbcc);
  });

  it('drops entries without an id', () => {
    expect(normalizeBeatorajaTimingVisualizers([{ judgeWidthMillis: 100 }, { id: 'ok' }])).toHaveLength(1);
  });

  it('returns an empty array on missing / malformed input', () => {
    expect(normalizeBeatorajaTimingVisualizers(undefined)).toEqual([]);
    expect(normalizeBeatorajaTimingVisualizers(null)).toEqual([]);
    expect(normalizeBeatorajaTimingVisualizers('nope')).toEqual([]);
  });
});
