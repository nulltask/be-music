import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintBGA, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicBGAData } from '../models.ts';
import { sameBGA } from '../playfield/part-data.ts';

/**
 * The BGA on a canvas over the BGA rect. It repaints a still image only when the picture changes, and a video every frame.
 */
export class BeMusicBGAElement extends BeMusicPlayfieldCanvasElement<BeMusicBGAData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicBGAData | undefined, old: BeMusicBGAData | undefined) => !sameBGA(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicBGAData): void {
    if (this.rect) paintBGA(context, data, this.rect);
  }

  protected override isBlank(data: BeMusicBGAData): boolean {
    return !data.shown;
  }
}
