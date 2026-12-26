import type { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const NODES = ['red', 'blue', 'red-off', 'blue-off'];

function gaugeView(
  dst: { x: number; y: number; w: number; h: number },
  gauge: object = {},
  options: Parameters<typeof fixtureView>[1] = {},
) {
  return fixtureView(
    {
      image: NODES.map((id, index) => ({ id, src: 0, x: index * 10, y: 0, w: 10, h: 20, divx: 2 })),
      gauge: { id: 'gauge', nodes: NODES, parts: 10, type: 1, range: 0, ...gauge },
      destination: [fixtureDestination('gauge', dst)],
    },
    options,
  );
}

const cellsOf = (view: ReturnType<typeof gaugeView>) => view.renderableChildren.slice(0, 10) as unknown as Sprite[];
const state = (value: number, mode = 4) => ({ resolveGaugeState: () => ({ value, max: 100, border: 0, mode }) });

describe('gauge entry', () => {
  it('draws a 4-node gauge with its own nodes in every gauge mode, a node by its first cell', () => {
    const view = gaugeView({ x: 100, y: 0, w: 200, h: 20 });
    view.update(fixtureContext(0, state(50)));
    // Red (x 0) up to half, then its unlit node (x 20); each image's first of two cells, 5 wide.
    expect(cellsOf(view).map((cell) => cell.texture.frame.x)).toEqual([0, 0, 0, 0, 0, 20, 20, 20, 20, 20]);
    expect(cellsOf(view)[0]!.texture.frame.width).toBe(5);
    view.dispose();
  });

  it('lays a gauge of negative width out from the right, its cells mirrored', () => {
    const view = gaugeView({ x: 300, y: 0, w: -200, h: 20 });
    view.update(fixtureContext(0, state(50)));
    const cells = cellsOf(view);
    expect([cells[0]!.x, cells[9]!.x]).toEqual([290, 110]);
    expect(cells[0]!.scale.x).toBeLessThan(0);
    view.dispose();
  });

  it('pulses the FLICKERING overlay on the last lit cell', () => {
    const view = gaugeView({ x: 100, y: 0, w: 200, h: 20 }, { type: 3, cycle: 102 });
    const overlay = view.renderableChildren[10] as unknown as Sprite;
    view.update(fixtureContext(25, state(50)));
    expect([overlay.visible, overlay.alpha, overlay.x]).toEqual([true, 0.5, 190]);
    view.update(fixtureContext(50, state(50)));
    expect(overlay.alpha).toBe(1);
    view.dispose();
  });

  it('deals a gauge into more cells, under the overlay, for a play mode the options changed', () => {
    const view = gaugeView(
      { x: 0, y: 0, w: 240, h: 20 },
      { type: 3, cycle: 102 },
      { resolveChangedModeGauges: () => [{ max: 120, border: 65 }] },
    );
    view.update(fixtureContext(50, { resolveGaugeState: () => ({ value: 60, max: 120, border: 65, mode: 2 }) }));
    const sprites = view.renderableChildren as unknown as Sprite[];
    // 24 cells of 5 each, whose thirteenth ends at the border; the overlay stays last.
    expect(sprites).toHaveLength(25);
    expect([sprites[0]!.width, sprites[23]!.x]).toEqual([10, 235]);
    expect([sprites[24]!.visible, sprites[24]!.x]).toEqual([true, 115]);
    view.dispose();
  });

  it("fills a result screen's gauge up from its minimum", () => {
    const view = gaugeView({ x: 100, y: 0, w: 200, h: 20 }, { starttime: 0, endtime: 1000 });
    const lit = (nowMs: number, extra: object) => {
      view.update(fixtureContext(nowMs, { ...state(80), ...extra }));
      return cellsOf(view).filter((cell) => cell.texture.frame.x === 0).length;
    };
    expect([0, 300, 900].map((nowMs) => lit(nowMs, { gaugeFillsUp: true }))).toEqual([0, 3, 8]);
    expect(lit(0, {})).toBe(8);
    view.dispose();
  });
});
