import type { LR2CustomOffset, LR2DestinationRect, LR2SkinOffset } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import {
  applyLR2Offsets,
  lr2ConfigOffsets,
  resizeByLR2Offsets,
  sumLR2Offsets,
  ZERO_LR2_OFFSET,
  type LR2OffsetResolver,
} from './offsets.ts';

const ROW: LR2DestinationRect = {
  time: 0,
  x: 100,
  y: 200,
  w: 40,
  h: 20,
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
};

const offsets =
  (values: Record<number, Partial<LR2SkinOffset>>): LR2OffsetResolver =>
  (id) =>
    values[id] === undefined ? undefined : { ...ZERO_LR2_OFFSET, ...values[id] };

function elementOf(...rows: Partial<LR2DestinationRect>[]) {
  const keyframes = rows.map((row) => ({ ...ROW, ...row }));
  return { destination: keyframes[0]!, keyframes };
}

describe('applyLR2Offsets', () => {
  test('moves right and up, and grows about the middle', () => {
    const element = elementOf({ offsets: [40] });
    const moved = applyLR2Offsets(element, element.destination, offsets({ 40: { x: 10, y: 30, w: 8, h: 4 } }));
    expect(moved).toMatchObject({ x: 100 + 10 - 4, y: 200 - 30 - 2, w: 48, h: 24 });
  });

  test('keeps the edge a negative size counts from', () => {
    const element = elementOf({ w: -40, h: -20, offsets: [40] });
    const moved = applyLR2Offsets(element, element.destination, offsets({ 40: { x: 10, y: 30, w: 8, h: 4 } }));
    // The rectangle is 60..100 by 180..200 before, and grows the same way as an ordinary one.
    expect(moved).toMatchObject({ x: 100 + 10 + 4, y: 200 - 30 + 2, w: -48, h: -24 });
  });

  test('adds up every offset the destination names, and skips the ones nothing sets', () => {
    const element = elementOf({ offsets: [3, 40, 41] });
    const moved = applyLR2Offsets(element, element.destination, offsets({ 3: { y: 50 }, 41: { y: 5, r: 90 } }));
    expect(moved).toMatchObject({ x: 100, y: 145, angle: -90 });
    expect(applyLR2Offsets(element, element.destination, offsets({}))).toBe(element.destination);
    const plain = elementOf({});
    expect(applyLR2Offsets(plain, plain.destination, offsets({ 3: { y: 50 } }))).toBe(plain.destination);
  });

  test('keeps the alpha inside its range after each offset', () => {
    const element = elementOf({ alpha: 0.5, offsets: [40, 41] });
    const alphaWith = (first: number, second: number): number =>
      applyLR2Offsets(element, element.destination, offsets({ 40: { a: first }, 41: { a: second } })).alpha;
    expect(alphaWith(-51, 0)).toBeCloseTo(0.3);
    // Down to nothing, then back up from there.
    expect(alphaWith(-255, 51)).toBeCloseTo(0.2);
    expect(alphaWith(255, -51)).toBeCloseTo(0.8);
  });

  test('leaves the alpha of an element that fades between two rows', () => {
    const resolve = offsets({ 40: { a: -255 } });
    const fading = elementOf({ alpha: 0, offsets: [40] }, { time: 100, alpha: 1, offsets: [40] });
    expect(applyLR2Offsets(fading, { ...fading.destination, alpha: 0.5 }, resolve).alpha).toBe(0.5);
    // On a row itself, and between rows of one colour, it applies.
    expect(applyLR2Offsets(fading, fading.keyframes[1]!, resolve).alpha).toBe(0);
    const moving = elementOf({ offsets: [40] }, { time: 100, x: 0, offsets: [40] });
    expect(applyLR2Offsets(moving, { ...moving.destination, x: 50 }, resolve).alpha).toBe(0);
  });
});

test('resizeByLR2Offsets takes the size and leaves the place', () => {
  const element = elementOf({ offsets: [32] });
  const resized = resizeByLR2Offsets(element, element.destination, offsets({ 32: { x: 10, y: 10, w: 8, h: 4 } }));
  expect(resized).toMatchObject({ x: 100, y: 200, w: 48, h: 24 });
});

test('sumLR2Offsets adds the offsets it knows', () => {
  const resolve = offsets({ 30: { h: 4 }, 49: { x: 2, h: 3 } });
  expect(sumLR2Offsets([30, 31, 49], resolve)).toEqual({ ...ZERO_LR2_OFFSET, x: 2, h: 7 });
  expect(sumLR2Offsets(undefined, resolve)).toEqual(ZERO_LR2_OFFSET);
});

test('lr2ConfigOffsets keeps to the axes the skin offers', () => {
  const offered: LR2CustomOffset = { name: 'Notes', id: 30, x: false, y: false, w: false, h: true, r: false, a: false };
  const resolve = lr2ConfigOffsets({
    customOffsets: [offered],
    config: { offsets: { 30: { x: 5, h: 6 }, 40: { x: 1 } } },
  });
  expect(resolve(30)).toEqual({ ...ZERO_LR2_OFFSET, h: 6 });
  expect(resolve(40)).toBeUndefined();
  expect(lr2ConfigOffsets({ customOffsets: [offered] })(30)).toBeUndefined();
});
