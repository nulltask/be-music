import { Container, type Filter, type Graphics } from 'pixi.js';
import { textResolution, visibleThickness } from './resolution.ts';
import { SkinGraphics } from './skin-graphics.ts';

/**
 * Builds a shape's geometry in white, `w` × `h` with its top-left corner at `(x, y)`; its place, colour and opacity come
 * with each draw.
 */
export type ShapeBuilder = (graphics: Graphics, x: number, y: number, w: number, h: number) => void;

/** One retained shape, and what its geometry was last built from. */
interface RetainedShape {
  readonly graphics: SkinGraphics;
  build: ShapeBuilder | undefined;
  w: number;
  h: number;
  /** The density it was built at, which a hairline's thickness follows. */
  density: number;
}

/** A filled rectangle. */
const SOLID: ShapeBuilder = (graphics, x, y, w, h) => {
  graphics.rect(x, y, w, h).fill(0xffffff);
};

/**
 * Shapes a skin draws again every frame whose geometry rarely changes: panel frames, key tops, meters, gauge cells.
 *
 * A pooled `Graphics` starts every frame blank, so everything on it is taken apart into triangles and uploaded 60 times a
 * second. Here the n-th shape of a frame keeps the geometry of the n-th shape of the frame before, and only a new builder
 * or size makes it again: a place is a position, a colour that drifts with the music a tint, and a fill that grows a
 * scale.
 *
 * Because the n-th shape is matched with the n-th, a skin draws the same shapes in the same order every frame and passes
 * an opacity (or a size) of 0 for the ones that do not show, which keep their place in the order without being drawn.
 *
 * Like a point layer, the shapes ride along with an anchor `Graphics`: they sit right after it and its point layers, above
 * everything drawn on it, share its opacity, and those a frame does not draw again are hidden when it renders.
 */
export class RetainedShapes {
  private readonly host = new Container();
  private readonly shapes: RetainedShape[] = [];
  private readonly anchor: Graphics;
  private cursor = 0;
  private touched = false;

  public constructor(anchor: Graphics) {
    this.anchor = anchor;
    this.host.label = 'retained-shapes';
    this.host.onRender = () => this.commit();
    // The host is a sibling, so trimming or destroying the pooled anchor does not destroy it as a child.
    anchor.once('destroyed', () => {
      if (!this.host.destroyed) this.host.destroy({ children: true, context: true });
    });
  }

  /** Draws all the shapes together through `filter`, which goes with them. */
  public setFilter(filter: Filter): void {
    this.host.filters = [filter];
    this.host.once('destroyed', () => filter.destroy());
  }

  /**
   * Draws `build`'s shape in the rectangle, in `color` at `alpha`, over the shapes drawn before it this frame. It is
   * built again for a new size; use {@link stretch} for a fill whose size changes from frame to frame.
   */
  public draw(build: ShapeBuilder, x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    const graphics = this.next(build, w, h, false, alpha > 0 && w > 0 && h > 0);
    if (graphics === undefined) return;
    graphics.position.set(x, y);
    graphics.scale.set(1, 1);
    graphics.rotation = 0;
    paint(graphics, color, alpha);
  }

  /**
   * {@link draw} for a shape built once, 1 × 1, and stretched over the rectangle: a plain or gradient fill, whose looks do
   * not depend on its size as an outline's would. `rotation` turns it about its top-left corner, in radians.
   */
  public stretch(
    build: ShapeBuilder,
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    alpha: number,
    rotation = 0,
  ): void {
    const graphics = this.next(build, 1, 1, true, alpha > 0 && w > 0 && h > 0);
    if (graphics === undefined) return;
    graphics.position.set(x, y);
    graphics.scale.set(visibleThickness(w), visibleThickness(h));
    graphics.rotation = rotation;
    paint(graphics, color, alpha);
  }

  /** A filled rectangle. */
  public rect(x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    this.stretch(SOLID, x, y, w, h, color, alpha);
  }

  /** A straight line `width` px thick, with flat ends. */
  public line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.sqrt(dx * dx + dy * dy);
    // The rectangle starts half the thickness to the line's left, seen along it.
    const left = length > 0 ? width / 2 / length : 0;
    this.stretch(SOLID, x1 + dy * left, y1 - dx * left, length, width, color, alpha, Math.atan2(dy, dx));
  }

  /**
   * The next shape of the frame, holding `build`'s geometry at `w` × `h`; `undefined` once a shape that does not show has
   * taken its place in the order. A `unit` shape is 1 × 1 and stretched to size by its scale.
   */
  private next(build: ShapeBuilder, w: number, h: number, unit: boolean, shows: boolean): Graphics | undefined {
    if (!this.touched) this.open();
    let shape = this.shapes[this.cursor];
    if (shape === undefined) {
      shape = { graphics: new SkinGraphics(), build: undefined, w: 0, h: 0, density: 0 };
      this.host.addChild(shape.graphics);
      this.shapes.push(shape);
    }
    this.cursor += 1;
    const { graphics } = shape;
    graphics.visible = shows;
    if (!shows) return undefined;
    const density = textResolution();
    if (
      shape.build !== build ||
      graphics.unit !== unit ||
      shape.w !== w ||
      shape.h !== h ||
      shape.density !== density
    ) {
      shape.build = build;
      shape.w = w;
      shape.h = h;
      shape.density = density;
      graphics.unit = unit;
      graphics.clear();
      build(graphics, 0, 0, w, h);
    }
    return graphics;
  }

  /** Starts this frame's shapes, right after the anchor and its point layers. */
  private open(): void {
    this.touched = true;
    this.cursor = 0;
    const { anchor, host } = this;
    const { parent } = anchor;
    if (!parent) return;
    if (host.parent !== parent) parent.addChild(host);
    // Moving a child makes Pixi rebuild the layer's draw list, so the host moves only when out of place.
    const { children } = parent;
    let place = parent.getChildIndex(anchor) + 1;
    while (children[place]?.label === 'point-layer') place += 1;
    if (children[place] === host) return;
    const from = parent.getChildIndex(host);
    parent.setChildIndex(host, from < place ? place - 1 : place);
  }

  /** Runs just before the shapes render: hides those this frame did not draw. */
  private commit(): void {
    this.host.alpha = this.anchor.alpha;
    const shown = this.touched ? this.cursor : 0;
    for (let index = shown; index < this.shapes.length; index += 1) this.shapes[index]!.graphics.visible = false;
    this.touched = false;
  }
}

function paint(graphics: Graphics, color: number, alpha: number): void {
  // The tint setter parses a colour even when nothing changes.
  if (graphics.tint !== color) graphics.tint = color;
  graphics.alpha = alpha;
}

const SHAPES = new WeakMap<Graphics, RetainedShapes>();

/** The retained shapes riding along with `anchor`, created on first use. */
export function retainedShapesFor(anchor: Graphics): RetainedShapes {
  let shapes = SHAPES.get(anchor);
  if (shapes === undefined) {
    shapes = new RetainedShapes(anchor);
    SHAPES.set(anchor, shapes);
  }
  return shapes;
}
