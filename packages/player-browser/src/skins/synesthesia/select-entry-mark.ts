import { type LibraryEntry } from '@be-music/player-skin-sdk';
import type { Container, Graphics } from 'pixi.js';
import { selectEntryMark } from '../pixi-kit/index.ts';
import { addSynesthesiaText } from './figures.ts';
import { SYN_DISPLAY_FONT } from './style.ts';

/** Draws a bar's mark as a soft capsule at (`x`, `y`), and returns where its title starts. */
export function drawSelectEntryMark(
  row: Graphics,
  layer: Container,
  entry: LibraryEntry,
  x: number,
  y: number,
  alpha: number,
): number {
  const mark = selectEntryMark(entry);
  if (!mark) return x;
  row.roundRect(x, y - 7, mark.width, 14, 4).fill({ color: mark.color, alpha: 0.15 });
  addSynesthesiaText(layer, mark.label, x + mark.width / 2, y, {
    size: 8,
    fill: mark.color,
    fontFamily: SYN_DISPLAY_FONT,
    letterSpacing: 0.6,
    anchorX: 0.5,
    anchorY: 0.5,
    alpha,
  });
  return x + mark.width + 8;
}
