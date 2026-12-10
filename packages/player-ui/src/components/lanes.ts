import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintLanes, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicLanesData } from '../models.ts';
import { sameLanes } from '../playfield/part-data.ts';

/**
 * Lane backgrounds, key beams and held long-note markers on a canvas over the lanes. The player hands it fresh lanes every frame; it repaints only when a lane, a key beam or a held marker changes.
 */
export class BeMusicLanesElement extends BeMusicPlayfieldCanvasElement<BeMusicLanesData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicLanesData | undefined, old: BeMusicLanesData | undefined) => !sameLanes(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicLanesData): void {
    paintLanes(context, data);
  }

  protected override isBlank(data: BeMusicLanesData): boolean {
    return data.lanes.length === 0;
  }
}
