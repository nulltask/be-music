import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintBombs, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicBombsData } from '../models.ts';
import { sameBombs } from '../playfield/part-data.ts';

/**
 * Hit effects on a canvas around the judge line. It stops repainting once no bomb shows.
 */
export class BeMusicBombsElement extends BeMusicPlayfieldCanvasElement<BeMusicBombsData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicBombsData | undefined, old: BeMusicBombsData | undefined) => !sameBombs(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicBombsData): void {
    paintBombs(context, data);
  }

  protected override isBlank(data: BeMusicBombsData): boolean {
    return data.bombs.length === 0;
  }
}
