import { Container, Graphics } from 'pixi.js';

/** Builds a shape's geometry in white, in the rectangle it is given; its colour and opacity come with each draw. */
export type ShapeBuilder = (graphics: Graphics, x: number, y: number, w: number, h: number) => void;

/** One retained shape, and what its geometry was last built from. */
interface RetainedShape {
  readonly graphics: Graphics;
  build: ShapeBuilder | undefined;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Shapes a skin draws again every frame whose geometry rarely changes: panel frames, key tops, turntables.
 *
 * A pooled `Graphics` starts every frame blank, so a stroked outline on it is taken apart into triangles and uploaded 60
 * times a second. Here the n-th shape of a frame keeps the geometry of the n-th shape of the frame before, and only a
 * new rectangle or builder makes it again; a colour that drifts with the music is a tint.
 *
 * Like a point layer, the shapes ride along with an anchor `Graphics`: they sit right after it and its point layers, above
 * everything drawn on it, and those a frame does not draw again are hidden when it renders.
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

  /** Draws `build`'s shape in the rectangle, in `color` at `alpha`, over the shapes drawn before it this frame. */
  public draw(build: ShapeBuilder, x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    if (!this.touched) this.open();
    const shape = this.next();
    if (shape.build !== build || shape.x !== x || shape.y !== y || shape.w !== w || shape.h !== h) {
      shape.build = build;
      shape.x = x;
      shape.y = y;
      shape.w = w;
      shape.h = h;
      shape.graphics.clear();
      build(shape.graphics, x, y, w, h);
    }
    const { graphics } = shape;
    // The tint setter parses a colour even when nothing changes.
    if (graphics.tint !== color) graphics.tint = color;
    graphics.alpha = alpha;
    graphics.visible = true;
  }

  private next(): RetainedShape {
    let shape = this.shapes[this.cursor];
    if (shape === undefined) {
      shape = { graphics: new Graphics(), build: undefined, x: 0, y: 0, w: 0, h: 0 };
      this.host.addChild(shape.graphics);
      this.shapes.push(shape);
    }
    this.cursor += 1;
    return shape;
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
    const shown = this.touched ? this.cursor : 0;
    for (let index = shown; index < this.shapes.length; index += 1) this.shapes[index]!.graphics.visible = false;
    this.touched = false;
  }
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
