import type { LR2BarBodyPlacement, LR2BarLayout, LR2DestinationRect } from '@be-music/skin-lr2';
import { describe, expect, it } from 'vite-plus/test';
import { evaluateLR2BarSlot, resolveLR2SelectBars, wrapIndex, type LR2SelectBarsInput } from './select-bars.ts';

function placement(x: number, y: number, overrides: Partial<LR2DestinationRect> = {}): LR2BarBodyPlacement {
  const destination = { time: 0, x, y, w: 100, h: 20, acc: 0, alpha: 1, r: 255, g: 255, b: 255, angle: 0, loop: 0 };
  const rect = { ...destination, timer: 0, ops: [], ...overrides } as unknown as LR2DestinationRect;
  return { destination: rect, keyframes: [rect], declarationOrder: 0 };
}

/** Slots 0-4, 20 pixels apart, on a slant; the focused one, slot 2, stands out by 50 pixels. */
const LAYOUT: Pick<LR2BarLayout, 'slots' | 'center'> = {
  center: 2,
  slots: [0, 1, 2, 3, 4].map((index) => ({
    index,
    off: placement(index * 10, index * 20),
    on: placement(index * 10 - 50, index * 20),
  })),
};

function resolve(overrides: Partial<LR2SelectBarsInput>) {
  return resolveLR2SelectBars({
    layout: LAYOUT,
    dialect: 'lr2',
    count: 10,
    position: 5,
    evaluate: (element) => element.destination,
    ...overrides,
  });
}

describe('resolveLR2SelectBars', () => {
  it('puts the entry under the cursor in the centre slot, on its `_ON` place', () => {
    const bars = resolve({});
    expect(bars.map((bar) => [bar.slot, bar.entryIndex, bar.focused, bar.rect.x, bar.rect.y])).toEqual([
      [1, 4, false, 10, 20],
      [2, 5, true, -30, 40],
      [3, 6, false, 30, 60],
      [4, 7, false, 40, 80],
    ]);
  });

  it('moves each bar toward the slot before it while the list scrolls', () => {
    const bars = resolve({ position: 5.5 });
    expect(bars.map((bar) => [bar.slot, bar.entryIndex, bar.rect.x, bar.rect.y])).toEqual([
      [1, 4, 5, 10],
      [2, 5, -10, 30],
      [3, 6, 0, 50],
      [4, 7, 35, 70],
    ]);
    // The slot itself stays: the flash and the clicks go by it.
    expect(bars[1]!.restRect.y).toBe(40);
  });

  it('wraps past both ends of the list', () => {
    expect(resolve({ position: -0.25 }).map((bar) => bar.entryIndex)).toEqual([8, 9, 0, 1]);
    expect(resolve({ position: 1, count: 2 }).map((bar) => bar.entryIndex)).toEqual([0, 1, 0, 1]);
  });

  it('draws the slots of an empty list without an entry', () => {
    expect(resolve({ count: 0 }).map((bar) => bar.entryIndex)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('draws the first slot in the beatoraja dialect only, where nothing lies before it', () => {
    const bars = resolve({ dialect: 'beatoraja', position: 5.5 });
    expect([bars[0]!.slot, bars[0]!.entryIndex, bars[0]!.rect.y]).toEqual([0, 3, 0]);
  });

  it('leaves out a slot whose place, or the place before it, is hidden', () => {
    const hidden = LAYOUT.slots[3]!.off!;
    const bars = resolve({ evaluate: (element) => (element === hidden ? undefined : element.destination) });
    expect(bars.map((bar) => bar.slot)).toEqual([1, 2]);
  });
});

describe('evaluateLR2BarSlot', () => {
  const ctx = {
    state: { ops: new Set<number>() } as never,
    timerActive: (timer: number) => timer === 0,
    elapsedSinceTimer: (timer: number) => (timer === 0 ? 1000 : 0),
  };

  it('reads the rows on the scene timer in an LR2 skin, whatever timer and ops they name', () => {
    const slot = placement(0, 0, { timer: 11, ops: [5] });
    expect(evaluateLR2BarSlot(ctx, 'lr2', slot)).toBe(slot.destination);
    expect(evaluateLR2BarSlot(ctx, 'lr2', placement(0, 0, { time: 1500 }))).toBeUndefined();
  });

  it('keeps the timer and the ops of the rows in the beatoraja dialect', () => {
    expect(evaluateLR2BarSlot(ctx, 'beatoraja', placement(0, 0, { timer: 11 }))).toBeUndefined();
    expect(evaluateLR2BarSlot(ctx, 'beatoraja', placement(0, 0, { ops: [5] }))).toBeUndefined();
    expect(evaluateLR2BarSlot(ctx, 'beatoraja', placement(0, 0))).toBeDefined();
  });
});

describe('wrapIndex', () => {
  it('maps an index inside the list to itself', () => {
    expect(wrapIndex(0, 5)).toBe(0);
    expect(wrapIndex(4, 5)).toBe(4);
  });

  it('wraps past the end and before the start, like a circular rail', () => {
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(7, 5)).toBe(2);
    expect(wrapIndex(-1, 5)).toBe(4);
    expect(wrapIndex(-6, 5)).toBe(4);
  });

  it('returns undefined for an empty list', () => {
    expect(wrapIndex(0, 0)).toBeUndefined();
    expect(wrapIndex(3, 0)).toBeUndefined();
  });
});
