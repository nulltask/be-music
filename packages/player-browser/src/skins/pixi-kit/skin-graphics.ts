import { Graphics, type StrokeInput } from 'pixi.js';
import { visibleThickness } from './resolution.ts';

/**
 * The `Graphics` the built-in Pixi skins draw with: a hairline never gets thinner than a device pixel.
 *
 * The player's texture for a Pixi skin is not multisampled, so a line under a device pixel thick shows only where it
 * happens to cover a pixel centre, and one side of a frame goes missing while the others stay. Strokes and thin filled
 * rectangles drawn here are widened to a pixel instead (see {@link visibleThickness}).
 */
export class SkinGraphics extends Graphics {
  /** Whether it holds a 1 × 1 shape that its scale stretches to size, whose geometry must stay as it is built. */
  public unit = false;

  public override rect(x: number, y: number, w: number, h: number): this {
    if (this.unit) return super.rect(x, y, w, h);
    return super.rect(x, y, visibleThickness(w), visibleThickness(h));
  }

  public override stroke(style?: StrokeInput): this {
    if (this.unit || typeof style !== 'object' || !('width' in style) || typeof style.width !== 'number')
      return super.stroke(style);
    const width = visibleThickness(style.width);
    return super.stroke(width === style.width ? style : { ...style, width });
  }
}
