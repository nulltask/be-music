import type { Graphics } from 'pixi.js';
import { addHitArea, resolveQuickPlayOptions, type PixiSelectFrame, type SkinTextOptions } from '../pixi-kit/index.ts';
import { SYN_DIM, SYN_DISPLAY_FONT, SYN_TEXT_FONT, SYN_VOID, SYN_WHITE } from './style.ts';

const ROW_HEIGHT = 29;
export const LANDSCAPE_QUICK_OPTIONS_INSET = 39;

export function drawQuickPlayOptions(
  graphics: Graphics,
  addText: (text: string, x: number, y: number, options: SkinTextOptions) => void,
  frame: PixiSelectFrame,
  accent: number,
  portrait: boolean,
): void {
  const items = resolveQuickPlayOptions(frame);
  const columns = portrait ? 4 : items.length;
  const width = (frame.designWidth - 32 - 6 * (columns - 1)) / columns;
  const top = frame.designHeight - (portrait ? 94 : LANDSCAPE_QUICK_OPTIONS_INSET);
  for (const [index, item] of items.entries()) {
    const x = 16 + (index % columns) * (width + 6);
    const y = top + Math.floor(index / columns) * (ROW_HEIGHT + 5);
    const controlWidth = 18;
    const resetX = x + width - controlWidth;
    const nextX = resetX - controlWidth;
    const valueX = x + (resetX - x) / 2;
    const valueY = y + 20;
    graphics
      .rect(x, y, width, ROW_HEIGHT)
      .fill({ color: SYN_VOID, alpha: 0.96 })
      .stroke({ color: accent, width: 1, alpha: 0.32 });
    graphics.rect(resetX, y + 5, 1, ROW_HEIGHT - 10).fill({ color: accent, alpha: 0.23 });

    const textStyle: SkinTextOptions = { fontFamily: SYN_DISPLAY_FONT, anchorX: 0.5, anchorY: 0.5, marquee: false };
    addText(item.label, valueX, y + 8, {
      ...textStyle,
      size: 7,
      letterSpacing: 0.8,
      fill: SYN_DIM,
      maxWidth: resetX - x - 8,
    });
    addText(item.value, valueX, valueY, {
      ...textStyle,
      size: 10,
      fill: item.step ? SYN_WHITE : SYN_DIM,
      maxWidth: nextX - x - controlWidth - 4,
    });

    if (item.step !== undefined && item.reset !== undefined) {
      const { step, reset } = item;
      const iconStyle: SkinTextOptions = { ...textStyle, fontFamily: SYN_TEXT_FONT, size: 12, fill: accent };
      addText('‹', x + controlWidth / 2, valueY, iconStyle);
      addText('›', nextX + controlWidth / 2, valueY, iconStyle);
      addText('↺', resetX + controlWidth / 2, y + ROW_HEIGHT / 2, iconStyle);
      addHitArea(x, y, controlWidth, ROW_HEIGHT, 'pointer', () => step(-1));
      addHitArea(nextX, y, controlWidth, ROW_HEIGHT, 'pointer', () => step(1));
      addHitArea(resetX, y, controlWidth, ROW_HEIGHT, 'pointer', reset);
    }
  }
}
