import type { Graphics } from 'pixi.js';
import { drawGlassPanel, drawGlassSurface } from './glass.ts';
import { markPoint, markTrail } from './grains.ts';
import { SYN_VOID, SYN_WHITE, synGlowTexture } from './style.ts';
import type { ButtonKeyCircle } from '@be-music/player-skin-sdk';
import { pointLayerFor, type RetainedShapes, type ShapeBuilder } from '../pixi-kit/index.ts';

/**
 * Shared Synesthesia drawing: hairline frames with lock-on corners (a rhythm-shooter targeting reticle) and projected point
 * clouds. Callers own the `Graphics`; these only append geometry.
 */

/** How brightly a 9 KEY key shows its colour: dim at rest, full while held. `lit` is the lane's key beam (0..1). */
export function buttonKeyAlpha(lit: number): number {
  return 0.3 + 0.7 * Math.max(0, Math.min(1, lit));
}

const DISC: ShapeBuilder = (graphics, x, y, w) => {
  graphics.circle(x + w / 2, y + w / 2, w / 2).fill(SYN_WHITE);
};
const RING: ShapeBuilder = (graphics, x, y, w) => {
  graphics.circle(x + w / 2, y + w / 2, w / 2).stroke({ color: SYN_WHITE, width: 1 });
};

/** A filled circle about `(x, y)`. */
export function drawDisc(
  shapes: RetainedShapes,
  x: number,
  y: number,
  radius: number,
  color: number,
  alpha: number,
): void {
  shapes.draw(DISC, x - radius, y - radius, radius * 2, radius * 2, color, alpha);
}

/** A hairline circle about `(x, y)`. */
export function drawRing(
  shapes: RetainedShapes,
  x: number,
  y: number,
  radius: number,
  color: number,
  alpha: number,
): void {
  shapes.draw(RING, x - radius, y - radius, radius * 2, radius * 2, color, alpha);
}

/** One round 9 KEY key: its own colour over the void, in a hairline rim of the same colour. */
export function drawButtonKey(
  shapes: RetainedShapes,
  { x, y, radius }: ButtonKeyCircle,
  color: number,
  lit: number,
): void {
  drawDisc(shapes, x, y, radius, SYN_VOID, 0.85);
  drawDisc(shapes, x, y, radius, color, buttonKeyAlpha(lit));
  drawRing(shapes, x, y, radius - 0.5, color, 0.9);
}

/**
 * Batches thousands of tiny additive shapes into a handful of draw instructions: rects and line segments are bucketed
 * by (target graphics, colour quantized to 4 bits per channel, alpha quantized to eighths, stroke width) and emitted as
 * one `fill` / `stroke` per bucket on {@link flush}. Emission order is bucket order, so only use it where overlap order does not matter
 * (additive light).
 */
export class ShapeBatch {
  /**
   * @param points When true, square rects are drawn as particles on the target's {@link pointLayerFor point layer}
   *   instead of `Graphics` geometry. Off for tests and for targets outside the scene graph.
   */
  private readonly points: boolean;

  public constructor(points = false) {
    this.points = points;
  }

  // Buckets are keyed by a packed integer and kept across flushes (only their data is reset), so a steady frame
  // allocates no keys, buckets, or arrays.
  private readonly rects = new Map<number, ShapeBucket>();
  private readonly lines = new Map<number, ShapeBucket>();
  private readonly ids = new Map<Graphics, number>();
  private readonly targets: Graphics[] = [];

  private id(graphics: Graphics): number {
    let id = this.ids.get(graphics);
    if (id === undefined) {
      id = this.targets.length;
      this.ids.set(graphics, id);
      this.targets.push(graphics);
    }
    return id;
  }

  public rect(graphics: Graphics, rawColor: number, alpha: number, x: number, y: number, w: number, h: number): void {
    const eighths = Math.round(Math.min(1, alpha) * 8);
    if (eighths <= 0) return;
    if (this.points && w === h) {
      // Square points become GPU particles (exact colour and alpha, no geometry rebuild), broken into fine grains so
      // every particle in the skin shares the audio orb's fine, dusty texture.
      markPoint(pointLayerFor(graphics), x + w / 2, y + h / 2, w, rawColor, alpha);
      return;
    }
    const key = (this.id(graphics) * 9 + eighths) * 4096 + colorIndex(rawColor);
    let bucket = this.rects.get(key);
    if (!bucket) {
      bucket = { target: this.id(graphics), color: quantizeColor(rawColor), alpha: eighths / 8, width: 0, data: [] };
      this.rects.set(key, bucket);
    }
    bucket.data.push(x, y, w, h);
  }

  /**
   * A soft glow sprite `size` px across centred on `(cx, cy)`, on its own particle layer next to `graphics`. Only drawn
   * in points mode; elsewhere (tests, targets outside the scene graph) it is skipped.
   */
  public glow(graphics: Graphics, color: number, alpha: number, cx: number, cy: number, size: number): void {
    if (!this.points || alpha <= 0.004 || size <= 0) return;
    pointLayerFor(graphics, synGlowTexture()).point(cx, cy, size, color, Math.min(1, alpha));
  }

  public line(
    graphics: Graphics,
    rawColor: number,
    alpha: number,
    width: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const eighths = Math.round(Math.min(1, alpha) * 8);
    if (eighths <= 0) return;
    if (this.points) {
      // Segments break into a trail of fine grains too, so trails, fish and sparks share the dusty texture.
      markTrail(pointLayerFor(graphics), x0, y0, x1, y1, width, rawColor, alpha);
      return;
    }
    this.strokeLine(graphics, rawColor, eighths, width, x0, y0, x1, y1);
  }

  /**
   * A solid stroked segment, never broken into grains: for motion streaks such as the warp's speed lines, which have
   * to read as continuous light.
   */
  public streak(
    graphics: Graphics,
    rawColor: number,
    alpha: number,
    width: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const eighths = Math.round(Math.min(1, alpha) * 8);
    if (eighths <= 0) return;
    this.strokeLine(graphics, rawColor, eighths, width, x0, y0, x1, y1);
  }

  private strokeLine(
    graphics: Graphics,
    rawColor: number,
    eighths: number,
    width: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const halfSteps = Math.min(63, Math.max(1, Math.round(width * 2)));
    const key = ((this.id(graphics) * 9 + eighths) * 64 + halfSteps) * 4096 + colorIndex(rawColor);
    let bucket = this.lines.get(key);
    if (!bucket) {
      bucket = {
        target: this.id(graphics),
        color: quantizeColor(rawColor),
        alpha: eighths / 8,
        width: halfSteps / 2,
        data: [],
      };
      this.lines.set(key, bucket);
    }
    bucket.data.push(x0, y0, x1, y1);
  }

  public flush(): void {
    for (const bucket of this.rects.values()) {
      const { data } = bucket;
      if (data.length === 0) continue;
      const graphics = this.targets[bucket.target]!;
      for (let index = 0; index < data.length; index += 4) {
        graphics.rect(data[index]!, data[index + 1]!, data[index + 2]!, data[index + 3]!);
      }
      graphics.fill({ color: bucket.color, alpha: bucket.alpha });
      data.length = 0;
    }
    for (const bucket of this.lines.values()) {
      const { data } = bucket;
      if (data.length === 0) continue;
      const graphics = this.targets[bucket.target]!;
      for (let index = 0; index < data.length; index += 4) {
        graphics.moveTo(data[index]!, data[index + 1]!).lineTo(data[index + 2]!, data[index + 3]!);
      }
      graphics.stroke({ color: bucket.color, width: bucket.width, alpha: bucket.alpha });
      data.length = 0;
    }
    // Pooled graphics can be handed out in a different order next frame; re-learn the targets each flush.
    this.ids.clear();
    this.targets.length = 0;
    if (this.rects.size + this.lines.size > 4096) {
      this.rects.clear();
      this.lines.clear();
    }
  }
}

/**
 * One batch shared by every Synesthesia renderer. Renderers draw synchronously and flush before returning, so sharing
 * is safe and lets steady frames reuse its buckets instead of allocating a batch per call.
 */
export const sharedShapeBatch: ShapeBatch = new ShapeBatch(true);

interface ShapeBucket {
  target: number;
  color: number;
  alpha: number;
  width: number;
  data: number[];
}

/** 12-bit index of a colour's {@link quantizeColor} bucket (the top nibble of each channel). */
function colorIndex(color: number): number {
  return ((color >> 12) & 0xf00) | ((color >> 8) & 0xf0) | ((color >> 4) & 0xf);
}

/** `color` snapped to 16 levels per channel (bucket-friendly, visually identical for light). */
function quantizeColor(color: number): number {
  return (color & 0xf0f0f0) | 0x080808;
}

/**
 * Lock-on reticle: four rounded corner brackets around `(x, y, w, h)` and an optional centre cross. `arm` is the
 * bracket length. `crossAngle` turns the cross about the centre in radians, in screen space (y points down), so a
 * positive angle turns it clockwise on screen and a negative one counter-clockwise.
 */
export function drawReticle(
  graphics: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  alpha: number,
  options: { arm?: number; width?: number; cross?: boolean; crossAngle?: number } = {},
): void {
  const arm = Math.min(options.arm ?? 10, w / 2, h / 2);
  const width = options.width ?? 1.5;
  const right = x + w;
  const bottom = y + h;
  const bend = Math.min(3, arm / 2);
  graphics
    .moveTo(x, y + arm)
    .lineTo(x, y + bend)
    .quadraticCurveTo(x, y, x + bend, y)
    .lineTo(x + arm, y)
    .moveTo(right - arm, y)
    .lineTo(right - bend, y)
    .quadraticCurveTo(right, y, right, y + bend)
    .lineTo(right, y + arm)
    .moveTo(right, bottom - arm)
    .lineTo(right, bottom - bend)
    .quadraticCurveTo(right, bottom, right - bend, bottom)
    .lineTo(right - arm, bottom)
    .moveTo(x + arm, bottom)
    .lineTo(x + bend, bottom)
    .quadraticCurveTo(x, bottom, x, bottom - bend)
    .lineTo(x, bottom - arm)
    // Square caps reach as far as round ones would; at these hairline widths the rounding is under a pixel, and Pixi
    // builds a round cap from a fan of segments for every arm end of every reticle, every frame.
    .stroke({ color, width, alpha, cap: 'square' });
  if (options.cross) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const size = Math.min(w, h) * 0.08 + 2;
    const angle = options.crossAngle ?? 0;
    // One arm runs along (dx, dy), the other along its perpendicular (-dy, dx).
    const dx = size * Math.cos(angle);
    const dy = size * Math.sin(angle);
    graphics
      .moveTo(cx - dx, cy - dy)
      .lineTo(cx + dx, cy + dy)
      .moveTo(cx + dy, cy - dx)
      .lineTo(cx - dy, cy + dx)
      .stroke({ color, width: 1, alpha });
  }
}

/** A near-black frame with a warm hairline rim and bright lock-on corners — a targeting-HUD take on a panel. */
export function drawFrame(
  graphics: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  rim: number,
  options: { fill?: number; arm?: number; emphasis?: boolean } = {},
): void {
  drawGlassSurface(graphics, x, y, w, h, options.fill ?? 0.96);
  graphics.rect(x, y, w, h).stroke({ color: rim, width: 1, alpha: options.emphasis ? 0.65 : 0.22 });
  drawReticle(graphics, x - 1, y - 1, w + 2, h + 2, SYN_WHITE, options.emphasis ? 0.9 : 0.3, {
    arm: options.arm ?? 9,
    width: 1.25,
  });
}

/** A hairline around the rectangle. */
export const HAIRLINE: ShapeBuilder = (graphics, x, y, w, h) => {
  graphics.rect(x, y, w, h).stroke({ color: SYN_WHITE, width: 1 });
};

const FRAME_CORNERS: ShapeBuilder = (graphics, x, y, w, h) => {
  drawReticle(graphics, x - 1, y - 1, w + 2, h + 2, SYN_WHITE, 1, { arm: 9, width: 1.25 });
};

/**
 * {@link drawFrame} for a panel drawn again every frame, such as the play HUD's, whose shapes keep their geometry.
 */
export function drawHUDFrame(shapes: RetainedShapes, x: number, y: number, w: number, h: number, rim: number): void {
  drawGlassPanel(shapes, x, y, w, h);
  shapes.draw(HAIRLINE, x, y, w, h, rim, 0.22);
  shapes.draw(FRAME_CORNERS, x, y, w, h, SYN_WHITE, 0.3);
}
