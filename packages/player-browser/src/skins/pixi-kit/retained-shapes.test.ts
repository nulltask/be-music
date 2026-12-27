import { Container, GlProgram, Graphics } from 'pixi.js';
import { expect, test, vi } from 'vite-plus/test';
import { pointLayerFor } from './particle-layer.ts';
import { retainedShapesFor, type ShapeBuilder } from './retained-shapes.ts';

// Compiling the GLSL program probes a WebGL context for its precision, which Node has none of.
vi.spyOn(GlProgram, 'from').mockReturnValue({} as GlProgram);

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
