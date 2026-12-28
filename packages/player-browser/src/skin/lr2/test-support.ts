/** Shared by the tests of what draws on an {@link LR2DrawSlice}. */

import { CanvasTextMetrics, Container, Sprite, Text } from 'pixi.js';
import { vi } from 'vite-plus/test';
import { LR2DrawSlice } from './draw-slice.ts';

/** The nodes `layer` shows, bottom first: its sprites, its texts and the nodes a slice was given whole. */
export function drawnNodes(layer: Container): Container[] {
  const visible = ({ children }: Container): Container[] => children.filter((child) => child.visible);
  return visible(layer)
    .flatMap(visible)
    .flatMap((child) => (child instanceof Sprite || child instanceof Text ? [child] : visible(child)));
}

/** What one frame of `draw` shows on a slice of its own, bottom first. */
export function drawFrame(draw: (slice: LR2DrawSlice) => void): Container[] {
  const layer = new Container();
  const slice = new LR2DrawSlice(layer);
  slice.begin();
  draw(slice);
  slice.end();
  return drawnNodes(layer);
}

/** Gives every system text a size, which Pixi measures on a canvas that Node does not have. */
export function measureTextsWithoutCanvas(): void {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({ width: 40, height: 20 } as CanvasTextMetrics);
}
