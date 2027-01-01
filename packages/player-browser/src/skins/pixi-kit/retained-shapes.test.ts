import { Container, GlProgram, Graphics, type Filter } from 'pixi.js';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { pointLayerFor } from './particle-layer.ts';
import { setTextResolution } from './resolution.ts';
import { retainedShapesFor, type ShapeBuilder } from './retained-shapes.ts';
import { shownShapes } from './test-support.ts';

// Compiling the GLSL program probes a WebGL context for its precision, which Node has none of.
vi.spyOn(GlProgram, 'from').mockReturnValue({} as GlProgram);

afterEach(() => setTextResolution(1));

function setup() {
  const layer = new Container();
  const anchor = new Graphics();
  const above = new Graphics();
  layer.addChild(anchor, above);
  const shapes = retainedShapesFor(anchor);
  const box = vi.fn<ShapeBuilder>((graphics, x, y, w, h) => {
    graphics.rect(x, y, w, h).fill(0xffffff);
  });
  const host = () => layer.getChildByLabel('retained-shapes')!;
  return { layer, anchor, above, shapes, box, host, render: () => host().onRender?.(undefined as never) };
}

test('keeps one set of shapes per anchor', () => {
  const { anchor, shapes } = setup();
  expect(retainedShapesFor(anchor)).toBe(shapes);
  expect(retainedShapesFor(new Graphics())).not.toBe(shapes);
});

test('builds a shape once and only colours it after that', () => {
  const { shapes, box, host, render } = setup();
  shapes.draw(box, 1, 2, 30, 40, 0xff8000, 0.5);
  render();
  shapes.draw(box, 1, 2, 30, 40, 0x0080ff, 0.25);
  expect(box).toHaveBeenCalledTimes(1);
  expect(host().children).toHaveLength(1);
  expect(host().children[0]).toMatchObject({ tint: 0x0080ff, alpha: 0.25, visible: true });
});

test('builds a shape again for a new rectangle or builder', () => {
  const { shapes, box, host, render } = setup();
  const circle = vi.fn<ShapeBuilder>((graphics, x, y, w) => {
    graphics.circle(x, y, w).fill(0xffffff);
  });
  shapes.draw(box, 0, 0, 10, 10, 0xffffff, 1);
  render();
  shapes.draw(box, 0, 0, 10, 12, 0xffffff, 1);
  expect(box).toHaveBeenCalledTimes(2);
  expect(host().children[0]!.getLocalBounds()).toMatchObject({ width: 10, height: 12 });
  render();
  shapes.draw(circle, 0, 0, 10, 12, 0xffffff, 1);
  expect(circle).toHaveBeenCalledTimes(1);
  // The old shape's geometry is gone.
  expect(host().children[0]!.getLocalBounds()).toMatchObject({ x: -10, width: 20 });
});

test('moves a shape without building it again', () => {
  const { shapes, box, host, render } = setup();
  shapes.draw(box, 1, 2, 30, 40, 0xffffff, 1);
  render();
  shapes.draw(box, 11, 22, 30, 40, 0xffffff, 1);
  expect(box).toHaveBeenCalledTimes(1);
  expect(box.mock.calls[0]!.slice(1)).toEqual([0, 0, 30, 40]);
  expect(host().children[0]!.position).toMatchObject({ x: 11, y: 22 });
});

test('stretches one unit shape over any rectangle', () => {
  const { layer, shapes, box, render } = setup();
  shapes.stretch(box, 1, 2, 30, 40, 0xffffff, 1);
  expect(shownShapes(layer)).toMatchObject([{ x: 1, y: 2, w: 30, h: 40 }]);
  shapes.stretch(box, 3, 4, 5, 6, 0xffffff, 1);
  expect(shownShapes(layer)).toMatchObject([{ x: 3, y: 4, w: 5, h: 6 }]);
  expect(box).toHaveBeenCalledTimes(1);
  // The same slot goes back to a shape at its own size and upright.
  render();
  shapes.line(0, 0, 0, 10, 2, 0xffffff, 1);
  render();
  shapes.draw(box, 7, 8, 9, 10, 0xffffff, 1);
  expect(shownShapes(layer)).toMatchObject([{ x: 7, y: 8, w: 9, h: 10 }]);
});

test.each([
  { name: 'level', line: [10, 20, 30, 20], corners: { minX: 10, minY: 18, maxX: 30, maxY: 22 } },
  { name: 'upright', line: [10, 20, 10, 50], corners: { minX: 8, minY: 20, maxX: 12, maxY: 50 } },
  { name: 'right to left', line: [30, 20, 10, 20], corners: { minX: 10, minY: 18, maxX: 30, maxY: 22 } },
] as const)('centres a $name line on its two ends', ({ line: [x1, y1, x2, y2], corners }) => {
  const { host, shapes } = setup();
  shapes.line(x1, y1, x2, y2, 4, 0xffffff, 1);
  const bounds = host().getLocalBounds();
  expect(bounds.minX).toBeCloseTo(corners.minX);
  expect(bounds.minY).toBeCloseTo(corners.minY);
  expect(bounds.maxX).toBeCloseTo(corners.maxX);
  expect(bounds.maxY).toBeCloseTo(corners.maxY);
});

test('keeps the place of a shape that does not show', () => {
  const { layer, shapes, box, render } = setup();
  const circle = vi.fn<ShapeBuilder>((graphics, x, y, w) => {
    graphics.circle(x, y, w).fill(0xffffff);
  });
  const frame = (alpha: number, w: number) => {
    shapes.draw(circle, 0, 0, 4, 4, 0xffffff, alpha);
    shapes.rect(0, 0, w, 4, 0xffffff, 1);
    shapes.draw(box, 5, 5, 6, 6, 0xffffff, 1);
    const shown = shownShapes(layer).map(({ kind, w: width }) => [kind, width]);
    render();
    return shown;
  };
  expect(frame(1, 9)).toEqual([
    ['circle', 8],
    ['rect', 9],
    ['rect', 6],
  ]);
  expect(frame(0, 0)).toEqual([['rect', 6]]);
  expect(frame(1, 7)).toHaveLength(3);
  expect(box).toHaveBeenCalledTimes(1);
  expect(circle).toHaveBeenCalledTimes(1);
});

test('shares its anchor’s opacity and draws through its own filter', () => {
  const { anchor, shapes, box, host, render } = setup();
  const filter = { destroy: vi.fn() } as unknown as Filter;
  shapes.setFilter(filter);
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 0.5);
  anchor.alpha = 0.4;
  render();
  expect(host()).toMatchObject({ alpha: 0.4, filters: [filter] });
  expect(anchor.filters ?? []).toEqual([]);
  anchor.destroy();
  expect(filter.destroy).toHaveBeenCalledOnce();
});

test('hides what a frame does not draw again', () => {
  const { shapes, box, host, render } = setup();
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  shapes.draw(box, 5, 5, 1, 1, 0xffffff, 1);
  render();
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  render();
  expect(host().children.map(({ visible }) => visible)).toEqual([true, false]);
  render();
  expect(host().children.map(({ visible }) => visible)).toEqual([false, false]);
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  expect(host().children[0]!.visible).toBe(true);
  expect(box).toHaveBeenCalledTimes(2);
});

test('sits right after its anchor and the anchor’s point layers', () => {
  const { layer, anchor, above, shapes, box, host, render } = setup();
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  expect(layer.children).toEqual([anchor, host(), above]);
  render();
  pointLayerFor(anchor).point(0, 0, 1, 0xffffff, 1);
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  expect(layer.children).toEqual([anchor, layer.getChildByLabel('point-layer'), host(), above]);
  render();
  // The anchor moves up in its layer, or to another one, and takes them along.
  layer.addChild(anchor);
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  expect(layer.children.indexOf(host())).toBe(layer.children.indexOf(anchor) + 1);
  render();
  const other = new Container();
  other.addChild(anchor);
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  expect(other.getChildByLabel('retained-shapes')).not.toBeNull();
  expect(layer.getChildByLabel('retained-shapes')).toBeNull();
});

test('goes with its anchor', () => {
  const { anchor, shapes, box, host } = setup();
  shapes.draw(box, 0, 0, 1, 1, 0xffffff, 1);
  const drawn = host();
  anchor.destroy();
  expect(drawn.destroyed).toBe(true);
});

test('builds a shape again when the display density changes', () => {
  const { shapes, box, render } = setup();
  shapes.draw(box, 0, 0, 10, 10, 0xffffff, 1);
  render();
  setTextResolution(0.5);
  shapes.draw(box, 0, 0, 10, 10, 0xffffff, 1);
  expect(box).toHaveBeenCalledTimes(2);
});

test('keeps a one-pixel rule at least a device pixel thick', () => {
  const { layer, shapes } = setup();
  setTextResolution(0.5);
  shapes.rect(0, 40, 480, 1, 0xffffff, 1);
  expect(shownShapes(layer)[0]).toMatchObject({ y: 40, w: 480, h: 2 });
});
