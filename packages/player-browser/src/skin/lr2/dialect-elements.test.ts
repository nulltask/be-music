import type { LR2ImageRect } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { pickLR2ImageSetSource, resolveLR2RateValue } from './dialect-elements.ts';

test('pickLR2ImageSetSource picks by the value', () => {
  const picture = (x: number): LR2ImageRect => ({
    imagePath: 'a.png',
    x,
    y: 0,
    w: 8,
    h: 8,
    divx: 1,
    divy: 1,
    cycle: 0,
    timer: 0,
  });
  const sources = [picture(0), undefined, picture(16)];
  expect(pickLR2ImageSetSource({ sources }, 2)).toBe(sources[2]);
  // Without a value it is the first, as for one past the end.
  expect(pickLR2ImageSetSource({ sources }, undefined)).toBe(sources[0]);
  expect(pickLR2ImageSetSource({ sources }, 3)).toBe(sources[0]);
  expect(pickLR2ImageSetSource({ sources }, 1)).toBeUndefined();
  expect(pickLR2ImageSetSource({ sources }, -1)).toBeUndefined();
});

describe('resolveLR2RateValue', () => {
  const none = (): undefined => undefined;

  test('follows a number between its two values', () => {
    const rateOf = (value: number | undefined, min: number, max: number): number | undefined =>
      resolveLR2RateValue({ type: -1, numberRange: { num: 312, min, max } }, (num) => (num === 312 ? value : 0), none);
    expect(rateOf(250, 0, 1000)).toBe(0.25);
    expect(rateOf(2000, 0, 1000)).toBe(1);
    expect(rateOf(undefined, 0, 1000)).toBe(0);
    // The other way around, it falls as the number grows.
    expect(rateOf(250, 1000, 0)).toBe(0.75);
  });

  test('reads the type without one', () => {
    expect(resolveLR2RateValue({ type: 10 }, none, (type) => type / 100)).toBe(0.1);
    expect(resolveLR2RateValue({ type: 10 }, none, none)).toBeUndefined();
  });
});
