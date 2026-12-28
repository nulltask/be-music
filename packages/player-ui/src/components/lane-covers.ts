import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintLaneCovers, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicLaneCoversData } from '../models.ts';
import { sameLaneCovers } from '../playfield/part-data.ts';

/**
 * SUDDEN+ and HIDDEN+ covers on a canvas over the lanes. It repaints only when a cover moves.
 */
export class BeMusicLaneCoversElement extends BeMusicPlayfieldCanvasElement<BeMusicLaneCoversData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicLaneCoversData | undefined, old: BeMusicLaneCoversData | undefined) =>
        !sameLaneCovers(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicLaneCoversData): void {
    paintLaneCovers(context, data);
  }

  protected override isBlank(data: BeMusicLaneCoversData): boolean {
    return data.areas.length === 0;
  }
}
