import type { PropertyDeclarations } from 'lit';
import { BeMusicPlayfieldCanvasElement } from '../playfield/canvas-element.ts';
import { paintJudgeLine, type BeMusicPlayfieldPaintContext } from '../playfield/paint.ts';
import type { BeMusicJudgeLineData } from '../models.ts';
import { sameJudgeLine } from '../playfield/part-data.ts';

/**
 * The judge line on a canvas the height of the line. It repaints only when the line moves.
 */
export class BeMusicJudgeLineElement extends BeMusicPlayfieldCanvasElement<BeMusicJudgeLineData> {
  static override properties: PropertyDeclarations = {
    ...BeMusicPlayfieldCanvasElement.properties,
    data: {
      attribute: false,
      hasChanged: (value: BeMusicJudgeLineData | undefined, old: BeMusicJudgeLineData | undefined) =>
        !sameJudgeLine(value, old),
    },
  };

  protected override paint(context: BeMusicPlayfieldPaintContext, data: BeMusicJudgeLineData): void {
    paintJudgeLine(context, data);
  }

  protected override isBlank(data: BeMusicJudgeLineData): boolean {
    return data.runs.length === 0;
  }
}
