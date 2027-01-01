/** Test support: reads what a skin drew with retained shapes, without a renderer. */

import { Container, Graphics } from 'pixi.js';

export { setTextResolution } from './resolution.ts';

/** A shape on screen: what it is, the rectangle it covers in its layer, its colour (`undefined` for a gradient) and opacity. */
export interface DrawnShape {
  kind: 'rect' | 'circle' | 'roundRect' | 'poly';
  x: number;
  y: number;
  w: number;
  h: number;
  color: number | undefined;
  alpha: number;
}

/** A blank `Graphics` on a layer of its own, for a skin to draw on. */
export function layerWithGraphics(): { layer: Container; graphics: Graphics } {
  const layer = new Container();
  const graphics = new Graphics();
  layer.addChild(graphics);
  return { layer, graphics };
}

/** The retained shapes showing on `layer`, in the order they are drawn, as they stand when it renders. */
export function shownShapes(layer: Container): DrawnShape[] {
  const shapes: DrawnShape[] = [];
  for (const host of layer.children) {
    if (host.label !== 'retained-shapes') continue;
    host.onRender?.(undefined as never);
    for (const child of host.children) if (child.visible) shapes.push(readShape(child as Graphics, host.alpha));
  }
  return shapes;
}

function readShape(graphics: Graphics, hostAlpha: number): DrawnShape {
  const instruction = graphics.context.instructions[0]!;
  if (instruction.action === 'texture') throw new Error('retained shapes hold paths, not textures');
  const { style, path } = instruction.data;
  const { position, scale } = graphics;
  const { action, data } = path.instructions[0]!;
  const [x, y, w, h] = outline(action, data as readonly unknown[]);
  return {
    kind: action as DrawnShape['kind'],
    x: position.x + x * scale.x,
    y: position.y + y * scale.y,
    w: w * scale.x,
    h: h * scale.y,
    color: style.fill ? undefined : graphics.tint,
    alpha: graphics.alpha * hostAlpha * (style.alpha ?? 1),
  };
}

/** The rectangle a path covers, without the thickness of its stroke. */
function outline(action: string, data: readonly unknown[]): [x: number, y: number, w: number, h: number] {
  if (action === 'circle') {
    const [x, y, radius] = data as [number, number, number];
    return [x - radius, y - radius, radius * 2, radius * 2];
  }
  if (action === 'poly') {
    const points = data[0] as readonly number[];
    const xs = points.filter((_, index) => index % 2 === 0);
    const ys = points.filter((_, index) => index % 2 === 1);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
  }
  const [x, y, w, h] = data as [number, number, number, number];
  return [x, y, w, h];
}
