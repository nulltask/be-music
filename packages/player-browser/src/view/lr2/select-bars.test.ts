import {
  loadLR2SkinFromSourceFiles,
  type LR2BarBodyPlacement,
  type LR2BarLayout,
  type LR2DestinationRect,
} from '@be-music/skin-lr2';
import { ImageSource, Texture } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { LR2SkinText } from '../../skin/lr2/skin-text.ts';
import { drawFrame } from '../../skin/lr2/test-support.ts';
import type { LR2BarFacts } from './select-bar-facts.ts';
import {
  evaluateLR2BarSlot,
  layoutLR2BarDistribution,
  listLR2SelectBarElements,
  resolveLR2ListRowPitch,
  resolveLR2SelectBars,
  wrapIndex,
  type LR2SelectBarsContext,
  type LR2SelectBarsInput,
} from './select-bars.ts';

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

describe('resolveLR2ListRowPitch', () => {
  const at = (...tops: (number | undefined)[]) => ({
    center: 1,
    slots: tops.flatMap((y, index) => (y === undefined ? [] : [{ index, off: placement(0, y) }])),
  });

  it('is the distance between the rows around the focused one', () => {
    expect(resolveLR2ListRowPitch(LAYOUT)).toBe(20);
    expect(resolveLR2ListRowPitch(at(450, 0, 570))).toBe(60);
    // A list that grows upward.
    expect(resolveLR2ListRowPitch(at(100, 74, 48))).toBe(26);
  });

  it('looks at the rows on one side when the other has none, and has a pitch without any', () => {
    expect(resolveLR2ListRowPitch(at(undefined, 0, 40, 80))).toBe(40);
    expect(resolveLR2ListRowPitch(at(0))).toBe(30);
    expect(resolveLR2ListRowPitch(at(0, 0, 0))).toBe(30);
  });
});

describe('listLR2SelectBarElements', () => {
  const part = (name: string, index: number, x: number, source = '0,0,8,8,1,1,0,0'): string[] => [
    `#SRC_BAR_${name},${index},0,${source}`,
    `#DST_BAR_${name},${index},0,${x},0,8,8,0,255,255,255,255`,
  ];
  /** Every part of a bar, the ones drawn first in beatoraja declared last. */
  const PARTS = [
    ...part('RIVAL', 0, 7),
    ...part('RIVAL_LAMP', 3, 6),
    ...part('MY_LAMP', 3, 5),
    ...part('LAMP', 3, 4),
    '#SRC_BAR_BODY,0,0,0,0,8,8,1,1,0,0',
    '#DST_BAR_BODY_OFF,0,0,0,0,100,10,0,255,255,255,255',
    '#DST_BAR_BODY_OFF,1,0,0,20,100,10,0,255,255,255,255',
    '#DST_BAR_BODY_ON,1,0,0,20,100,10,0,255,255,255,255',
    '#BAR_CENTER,1',
    ...part('FLASH', 0, 8),
  ];
  const DIALECT_PARTS = [
    ...part('LABEL', 1, 3),
    ...part('LABEL', 2, 2),
    ...part('TROPHY', 2, 1),
    ...PARTS,
    ...part('GRAPH', 0, 9, '0,0,11,2,11,1,0,0'),
  ];

  /** The labels and places of what the bar of `facts`, in the focused slot, draws, in drawing order. */
  function draw(rows: readonly string[], facts: Partial<LR2BarFacts>): [string, number, number][] {
    const csv = new TextEncoder().encode(['#IMAGE,sheet.png', ...rows].join('\n'));
    const { barLayout, dialect } = loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', csv]]))!;
    const source = new ImageSource({ resource: { width: 16, height: 16 } as unknown as ImageBitmap });
    const rect = barLayout.slots[1]!.on!.destination;
    const entry = { kind: 'chart', chart: {} } as unknown as LR2BarFacts['entry'];
    const [body] = barLayout.bodies;
    const context = {
      textures: new Map([['sheet.png', new Texture({ source })]]),
      state: { ops: new Set<number>() },
      timerActive: () => true,
      elapsedSinceTimer: () => 0,
      text: new LR2SkinText([]),
      bars: [
        {
          slot: 1,
          entryIndex: 0,
          focused: true,
          rect,
          restRect: rect,
          facts: { entry, body, title: '', titleIndex: 0, lamps: {}, labels: [], ...facts },
        },
      ],
    } as unknown as LR2SelectBarsContext;
    const elements = listLR2SelectBarElements(barLayout, dialect).sort((a, b) => a.order - b.order);
    const nodes = drawFrame((slice) => {
      for (const element of elements) element.draw(context, slice);
    });
    return nodes.map(({ label, x, y }) => [label.replace(/\[.*/u, ''), x, y]);
  }

  it('draws the lamps and the mark against a rival at their own places in an LR2 skin', () => {
    expect(draw(PARTS, { lamps: { myLamp: 'clear', rivalLamp: 'clear' }, rival: 'win' })).toEqual([
      ['bar-rival', 7, 20],
      ['bar-rival-lamp', 6, 20],
      ['bar-my-lamp', 5, 20],
      ['bar-body', 0, 20],
      ['bar-flash', 8, 20],
    ]);
    expect(draw(PARTS, { lamps: { lamp: 'clear' } }).map(([label]) => label)).toEqual([
      'bar-lamp',
      'bar-body',
      'bar-flash',
    ]);
  });

  it('draws the whole bar at the place of its first body on a skin of beatoraja’s dialect', () => {
    const counts = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
    const facts = {
      lamps: { myLamp: 'clear', rivalLamp: 'clear' },
      rival: 'win',
      trophy: 2,
      labels: [2, 1],
      distribution: counts,
    } as const;
    expect(draw(DIALECT_PARTS, facts)).toEqual([
      ['bar-body', 0, 20],
      ['bar-graph', 9, 20],
      ['bar-trophy', 1, 20],
      ['bar-my-lamp', 5, 20],
      ['bar-rival-lamp', 6, 20],
      ['bar-label', 2, 20],
      ['bar-label', 3, 20],
    ]);
  });
});

describe('layoutLR2BarDistribution', () => {
  const dst = { x: 10, y: 5, w: 100, h: 4 } as LR2DestinationRect;
  const source = { divx: 3, divy: 2, cycle: 200 };
  const layout = (counts: number[], elapsed = 0, cells = source) =>
    layoutLR2BarDistribution(cells, counts, dst, elapsed).map(({ cell, rect }) => [cell, rect.x, rect.w]);

  it('shares the width out, the best from the left, and skips the empty bands', () => {
    expect(layout([1, 0, 3])).toEqual([
      [2, 10, 75],
      [0, 85, 25],
    ]);
  });

  it('plays the further sets of cells as frames', () => {
    expect(layout([0, 1, 0], 100)).toEqual([[4, 10, 100]]);
    expect(layout([0, 1, 0], 250)).toEqual([[1, 10, 100]]);
  });

  it('draws nothing for a folder without charts or a source with too few cells', () => {
    expect(layout([0, 0, 0])).toEqual([]);
    expect(layout([1, 1, 1], 0, { divx: 2, divy: 1, cycle: 0 })).toEqual([]);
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
