import type { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { retainedShapesFor } from '../pixi-kit/index.ts';
import { layerWithGraphics, setTextResolution, shownShapes } from '../pixi-kit/test-support.ts';
import { drawGaugeCells } from './player-hud.ts';

const groove = { x: 20, y: 100, w: 200, h: 14 };

describe('drawGaugeCells', () => {
  it.each([10, 12, 14])('keeps the clear marker inside a %i-pixel gauge', (barH) => {
    const { layer, graphics } = layerWithGraphics();
    drawGaugeCells(retainedShapesFor(graphics), { gauge: 53, clearThreshold: 80 }, groove, barH);
    const marker = shownShapes(layer).at(-1)!;
    expect(marker.y).toBe(groove.y + (groove.h - barH) / 2);
    expect(marker.h).toBe(barH);
    expect(marker.y + marker.h).toBeLessThanOrEqual(groove.y + groove.h);
  });

  it('keeps a device pixel between cells on a small display', () => {
    const { layer, graphics } = layerWithGraphics();
    setTextResolution(0.5);
    drawGaugeCells(retainedShapesFor(graphics), { gauge: 53, clearThreshold: 80 }, groove, 12);
    setTextResolution(1);
    // The first shape is the glow under the lit cells.
    const [, first, second] = shownShapes(layer);
    expect(second!.x - (first!.x + first!.w)).toBeCloseTo(2);
  });

  it('fills up by colour and opacity, building no shape again', () => {
    const { layer, graphics } = layerWithGraphics();
    const draw = (gauge: number) => {
      drawGaugeCells(retainedShapesFor(graphics), { gauge, clearThreshold: 80 }, groove, 12);
      return shownShapes(layer);
    };
    const low = draw(20);
    const contexts = layer.getChildByLabel('retained-shapes')!.children.map((child) => (child as Graphics).context);
    const clears = contexts.map((context) => vi.spyOn(context, 'clear'));
    const full = draw(100);
    for (const clear of clears) expect(clear).not.toHaveBeenCalled();
    expect(layer.getChildByLabel('retained-shapes')!.children).toHaveLength(contexts.length);
    expect(full.map(({ color, alpha }) => [color, alpha])).not.toEqual(low.map(({ color, alpha }) => [color, alpha]));
  });
});
