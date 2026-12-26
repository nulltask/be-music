import { describe, expect, it } from 'vite-plus/test';
import { cursorShape } from './select-cursor.ts';
import { OPTION_GAP, resolveBanner, resolveSelectPlan } from './select-layout.ts';
import { optionSlabs } from './select-options.ts';
import { levelLight } from './select-rows.ts';

const STAGES = [
  ['landscape', 854, 480],
  ['portrait', 480, 854],
] as const;

describe('resolveSelectPlan', () => {
  it.each(STAGES)('keeps the lines of the %s card in order', (_name, width, height) => {
    const { card } = resolveSelectPlan(width, height);
    const lines = [
      card.card.y,
      card.genreY,
      card.titleY,
      card.artistY,
      card.ruleY,
      card.factsY,
      card.factsY + card.factsH,
      card.difficultyY,
      card.fileY,
      card.recordY,
      card.buttonsY,
      card.buttonsY + card.buttonsH,
      card.bannerY,
      card.bottom,
    ];
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
    const [play, practice] = card.buttonW;
    expect(card.card.w - card.pad * 2 - play - practice).toBeGreaterThan(48);
  });

  it.each(STAGES)('keeps the search, the list and the options apart on the %s stage', (_name, width, height) => {
    const { search, list, options, listW } = resolveSelectPlan(width, height);
    expect(search.x).toBe(list.listX);
    expect(search.w).toBe(listW);
    expect(search.y + search.h).toBeLessThan(list.listTop);
    expect(height - list.listBottomInset).toBeLessThan(options.y);
    expect(options.y + options.h).toBeLessThanOrEqual(height);
    expect(options.x + options.w).toBeLessThan(width);
  });
});

describe('resolveBanner', () => {
  const { card } = resolveSelectPlan(854, 480);

  it('fits a banner to the card and ends the card under it', () => {
    const { box, cardH } = resolveBanner(card, { width: 300, height: 80 });
    expect(box!.w).toBe(card.card.w - card.pad * 2);
    expect(box!.h).toBeCloseTo((box!.w * 80) / 300);
    expect(card.card.y + cardH).toBeCloseTo(box!.y + box!.h + card.pad);
  });

  it('cuts a tall image off at the lowest the card may reach', () => {
    const { box, cardH } = resolveBanner(card, { width: 100, height: 400 });
    expect(card.card.y + cardH).toBe(card.bottom);
    expect(box!.y + box!.h).toBe(card.bottom - card.pad);
  });

  it('closes the card under the buttons without a banner', () => {
    for (const image of [undefined, { width: 0, height: 80 }]) {
      const { box, cardH } = resolveBanner(card, image);
      expect(box).toBeUndefined();
      expect(card.card.y + cardH).toBeGreaterThan(card.buttonsY + card.buttonsH);
    }
  });
});

describe('optionSlabs', () => {
  it('spreads the options over one row on the landscape stage', () => {
    const plan = resolveSelectPlan(854, 480);
    const slabs = optionSlabs(plan, 8);
    expect(new Set(slabs.map(({ y }) => y)).size).toBe(1);
    expect(slabs[0]!.x).toBe(plan.options.x);
    expect(slabs[7]!.x + slabs[7]!.w).toBeCloseTo(plan.options.x + plan.options.w);
    expect(slabs[1]!.x - slabs[0]!.x - slabs[0]!.w).toBeCloseTo(OPTION_GAP);
  });

  it('wraps them on the portrait stage', () => {
    const plan = resolveSelectPlan(480, 854);
    const slabs = optionSlabs(plan, 6);
    expect(slabs[4]!.x).toBe(slabs[0]!.x);
    expect(slabs[4]!.y).toBe(slabs[0]!.y + slabs[0]!.h + OPTION_GAP);
    expect(slabs[5]!.y + slabs[5]!.h).toBe(plan.options.y + plan.options.h);
  });
});

describe('cursorShape', () => {
  const bar = { x: 320, y: 92, w: 512, h: 26 };

  it('covers its bar at rest, reaching out on the left', () => {
    const shape = cursorShape(bar, bar.y, 0);
    expect(shape.x).toBeLessThan(bar.x);
    expect(shape.x + shape.w).toBe(bar.x + bar.w);
    expect([shape.y, shape.h]).toEqual([bar.y, bar.h]);
  });

  it('is drawn out behind itself, up when it runs down and down when it runs up', () => {
    const down = cursorShape(bar, 200, 600);
    expect(down.y).toBeLessThan(200);
    expect(down.y + down.h).toBeCloseTo(200 + bar.h);
    expect(down.w).toBeLessThan(cursorShape(bar, 200, 0).w);
    const up = cursorShape(bar, 200, -600);
    expect(up.y).toBe(200);
    expect(up.h).toBeCloseTo(down.h);
  });

  it('gets no longer than its limit', () => {
    expect(cursorShape(bar, 200, 1e6).h).toBe(cursorShape(bar, 200, 1e5).h);
  });
});

describe('levelLight', () => {
  it('has a colour of its own along the levels, and one end for all beyond them', () => {
    expect(new Set([1, 4, 7, 10, 12].map(levelLight)).size).toBe(5);
    expect(levelLight(25)).toBe(levelLight(12));
    expect(levelLight(-1)).toBe(levelLight(0));
    expect(levelLight(Number.NaN)).toBe(levelLight(0));
  });
});
