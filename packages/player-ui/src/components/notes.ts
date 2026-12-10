import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintNotes, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicNotesData } from '../models.ts';
import { blankNotes, sameNotes } from '../playfield/part-data.ts';

/**
 * Tap notes, long notes, mines and measure lines on a canvas from the lanes' top to the stage's bottom edge. With
 * nothing on the lanes (an intro, a break) it hides its canvas and stops repainting.
 */
export class BeMusicNotesElement extends BeMusicPlayfieldCanvasElement<BeMusicNotesData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicNotesData | undefined, old: BeMusicNotesData | undefined) => !sameNotes(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicNotesData): void {
    paintNotes(context, data);
  }

  protected override isBlank(data: BeMusicNotesData): boolean {
    return blankNotes(data);
  }
}
