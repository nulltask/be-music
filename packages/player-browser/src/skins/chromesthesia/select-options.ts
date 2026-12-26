import { type SkinTextOptions } from '../pixi-kit/index.ts';
import { resolveQuickPlayOptions } from './select-model.ts';
import type { SelectDraw } from './select-card.ts';
import { OPTION_GAP, OPTION_H, type SelectPlan } from './select-layout.ts';
import { AZURE, DIM, STAR, TEXT_FONT } from './style.ts';
import { addText, display } from './text.ts';

/** Width of each of an option's three controls: back, on, and to the default. */
const CONTROL_W = 18;

/** The play options along the foot, each changed in place: one solid bar, cut into cells. */
export function drawSelectOptions(draw: SelectDraw, plan: SelectPlan): void {
  const { frame, shapes, root, touch, accent } = draw;
  const { options: bar } = plan;
  const items = resolveQuickPlayOptions(frame);
  const columns = plan.optionColumns || items.length;
  const pitch = (bar.w + OPTION_GAP) / columns;
  const w = pitch - OPTION_GAP;
  items.forEach((item, index) => {
    const x = bar.x + (index % columns) * pitch;
    const y = bar.y + Math.floor(index / columns) * (OPTION_H + OPTION_GAP);
    const resetX = x + w - CONTROL_W;
    const onX = resetX - CONTROL_W;
    // The value is centred between the two arrows, and its name over it.
    const centre = (x + resetX) / 2;
    const { step, reset } = item;
    shapes.rect(resetX, y, 1, OPTION_H).fill({ color: DIM, alpha: 0.22 });
    shapes.rect(x, y, 2, OPTION_H).fill({ color: accent, alpha: step ? 0.75 : 0.2 });
    const middle: SkinTextOptions = { anchorX: 0.5, marquee: false };
    addText(root, item.label, centre, y + 8.5, {
      ...display(7, DIM),
      ...middle,
      letterSpacing: 0.8,
      maxWidth: resetX - x - 8,
    });
    const valueY = y + 20;
    addText(root, item.value, centre, valueY, {
      ...display(10, step ? STAR : DIM),
      ...middle,
      maxWidth: onX - x - CONTROL_W - 4,
    });
    if (step === undefined || reset === undefined) return;
    const icon: SkinTextOptions = { ...middle, size: 12, fill: accent, fontFamily: TEXT_FONT };
    addText(root, '‹', x + CONTROL_W / 2 + 1, valueY, icon);
    addText(root, '›', onX + CONTROL_W / 2, valueY, icon);
    addText(root, '↺', resetX + CONTROL_W / 2, y + OPTION_H / 2, icon);
    const cell = (at: number) => ({ x: at, y, w: CONTROL_W, h: OPTION_H });
    touch.add(`option-${index}-back`, cell(x), AZURE, () => step(-1));
    touch.add(`option-${index}-on`, cell(onX), AZURE, () => step(1));
    touch.add(`option-${index}-reset`, cell(resetX), AZURE, reset);
  });
}

/** The cells of the options, for the slabs behind them: one per row, so the field shows between the rows. */
export function optionSlabs(plan: SelectPlan, count: number): { x: number; y: number; w: number; h: number }[] {
  const { options: bar, optionColumns } = plan;
  const columns = optionColumns || count;
  const pitch = (bar.w + OPTION_GAP) / columns;
  return Array.from({ length: count }, (_, index) => ({
    x: bar.x + (index % columns) * pitch,
    y: bar.y + Math.floor(index / columns) * (OPTION_H + OPTION_GAP),
    w: pitch - OPTION_GAP,
    h: OPTION_H,
  }));
}
