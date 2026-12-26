import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaHitErrorVisualizers } from './hit-error-visualizer.ts';

describe('normalizeBeatorajaHitErrorVisualizers', () => {
  const half = (color: number): { color: number; alpha: number } => ({ color, alpha: 0x80 / 255 });

  it("fills in beatoraja's defaults", () => {
    expect(normalizeBeatorajaHitErrorVisualizers([{ id: 'hit' }])).toEqual([
      {
        id: 'hit',
        width: 301,
        judgeWidthMillis: 150,
        lineWidth: 1,
        colorMode: true,
        hitErrorMode: true,
        emaMode: 1,
        lineColor: half(0x99ccff),
        centerColor: { color: 0xffffff, alpha: 1 },
        emaColor: { color: 0xff0000, alpha: 1 },
        judgeColors: [0x99ccff, 0xf2cb30, 0x14cc8f, 0xff1ab3, 0xcc2929].map(half),
        alpha: 0.1,
        windowLength: 30,
        drawDecay: true,
        ifCodes: [],
      },
    ]);
  });

  it('reads the authored fields within their limits', () => {
    const [meter] = normalizeBeatorajaHitErrorVisualizers([
      { id: 'hit', lineWidth: 9, windowLength: 500, colorMode: 0, hiterrorMode: 0, emaMode: 3, transparent: 1 },
    ]);
    expect(meter).toMatchObject({ lineWidth: 4, windowLength: 100, colorMode: false, hitErrorMode: false, emaMode: 3 });
    expect(meter?.judgeColors[4]).toEqual({ color: 0xcc2929, alpha: 0 });
  });

  it('drops entries without an id and keeps `if` codes', () => {
    const meters = normalizeBeatorajaHitErrorVisualizers([{ width: 1 }, { if: [900], value: { id: 'hit' } }]);
    expect(meters.map(({ id, ifCodes }) => ({ id, ifCodes }))).toEqual([{ id: 'hit', ifCodes: [900] }]);
    expect(normalizeBeatorajaHitErrorVisualizers(undefined)).toEqual([]);
  });
});
