import type { LR2DestinationRect } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { easeLR2Keyframe, evaluateElementDestination, evaluateKeyframes } from './keyframes.ts';

function row(overrides: Partial<LR2DestinationRect> = {}): LR2DestinationRect {
  return {
    time: 0,
    x: 0,
    y: 0,
    w: 30,
    h: 40,
    acc: 0,
    alpha: 1,
    r: 255,
    g: 255,
    b: 255,
    blend: 1,
    filter: 0,
    angle: 0,
    center: 0,
    loop: 0,
    timer: 0,
    ops: [],
    op4: 0,
    ...overrides,
  };
}

/** Rows at the given times that move `x` by 100 each, all with the first row's `loop`. */
function rows(times: number[], loop: number, overrides: Partial<LR2DestinationRect> = {}): LR2DestinationRect[] {
  return times.map((time, index) => row({ time, x: index * 100, loop, ...overrides }));
}

describe('evaluateKeyframes', () => {
  test('hides an element before its first row, also when it is the only one', () => {
    expect(evaluateKeyframes(rows([500], 0), 499)).toBeUndefined();
    expect(evaluateKeyframes(rows([500], 0), 500)?.x).toBe(0);
    expect(evaluateKeyframes(rows([500, 600], 600), 499)).toBeUndefined();
  });

  test('hides an element with a negative loop after its last row', () => {
    expect(evaluateKeyframes(rows([0, 100], -1), 100)?.x).toBe(100);
    expect(evaluateKeyframes(rows([0, 100], -1), 101)).toBeUndefined();
    expect(evaluateKeyframes(rows([500], -1), 501)).toBeUndefined();
  });

  test('holds the last row when the loop points at it', () => {
    expect(evaluateKeyframes(rows([0, 100], 100), 50)?.x).toBe(50);
    expect(evaluateKeyframes(rows([0, 100], 100), 5000)?.x).toBe(100);
  });

  test('wraps back to an earlier loop', () => {
    const wrapped = rows([0, 100, 200], 100);
    expect(evaluateKeyframes(wrapped, 200)?.x).toBe(200);
    expect(evaluateKeyframes(wrapped, 250)?.x).toBe(150);
    expect(evaluateKeyframes(wrapped, 300)?.x).toBe(100);
  });

  test('draws the first row as it is when the loop lands ahead of it, and stays there for a loop past the end', () => {
    expect(evaluateKeyframes(rows([500, 1000], 0), 1200)?.x).toBe(0);
    expect(evaluateKeyframes(rows([0, 100], 300), 50)?.x).toBe(0);
    expect(evaluateKeyframes(rows([0, 100], 300), 900)?.x).toBe(0);
  });

  test('eases by the acc of the row a segment starts from', () => {
    const eased = (acc: number, next: number) =>
      evaluateKeyframes([row({ acc, loop: 100 }), row({ acc: next, time: 100, x: 80 })], 50)?.x;
    expect(eased(0, 1)).toBe(40);
    expect(eased(1, 0)).toBe(10);
    expect(eased(2, 0)).toBe(70);
    expect(eased(3, 0)).toBe(0);
  });

  test('takes blend, filter and center from the row a segment starts from', () => {
    const resolved = evaluateKeyframes(
      [row({ blend: 2, filter: 1, center: 7, loop: 100 }), row({ blend: 1, time: 100, x: 80 })],
      50,
    );
    expect(resolved).toMatchObject({ blend: 2, filter: 1, center: 7 });
  });

  test('draws nothing when the rows run backwards in time', () => {
    expect(evaluateKeyframes(rows([100, 0], 0), 100)).toBeUndefined();
  });
});

describe('easeLR2Keyframe', () => {
  test('meets both ends for every moving curve', () => {
    for (const acc of [0, 1, 2]) {
      expect(easeLR2Keyframe(0, acc)).toBe(0);
      expect(easeLR2Keyframe(1, acc)).toBe(1);
    }
  });
});

describe('evaluateElementDestination', () => {
  test('evaluates a single row against its own timer', () => {
    const only = row({ timer: 7, time: 100 });
    const element = { destination: only, keyframes: [only] };
    expect(evaluateElementDestination(element, (timer) => (timer === 7 ? 100 : 0))).toBe(only);
    expect(evaluateElementDestination(element, () => 0)).toBeUndefined();
  });

  test('falls back to the destination when an element carries no rows', () => {
    const only = row();
    expect(evaluateElementDestination({ destination: only, keyframes: [] }, () => 0)).toBe(only);
  });
});
