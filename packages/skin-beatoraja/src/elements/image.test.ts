import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin } from '../lua.ts';
import { imageFrameAt, imageFrameRect, imageListIndex, imageRefFrame, normalizeBeatorajaImages } from './image.ts';

describe('normalizeBeatorajaImages', () => {
  it('fills in default field values for sparsely-authored entries', () => {
    const out = normalizeBeatorajaImages([{ id: 1, src: 0, x: 0, y: 0, w: 8, h: 8 }]);
    expect(out).toEqual([
      {
        id: 1,
        src: 0,
        x: 0,
        y: 0,
        w: 8,
        h: 8,
        divx: 1,
        divy: 1,
        timer: 0,
        cycle: 0,
        ref: 0,
        len: 0,
        act: 0,
        click: 0,
        // disapearLine defaults to -1 (= no clip). Hidden-cover entries set this to a positive
        // value (e.g., 140 in the play7 reference theme).
        disapearLine: -1,
        isDisapearLineLinkLift: false,
        ifCodes: [],
      },
    ]);
  });

  it('parses hiddenCover-style fields (disapearLine + isDisapearLineLinkLift) as numbers / booleans', () => {
    const out = normalizeBeatorajaImages([
      {
        id: 'hidden-cover',
        src: 12,
        x: 0,
        y: 0,
        w: 390,
        h: 580,
        disapearLine: 140,
        isDisapearLineLinkLift: true,
      },
    ]);
    expect(out[0]?.disapearLine).toBe(140);
    expect(out[0]?.isDisapearLineLinkLift).toBe(true);
  });

  it('links the line of a hiddenCover to the lift unless it says otherwise', () => {
    const covers = [
      { id: 'a', disapearLine: 100 },
      { id: 'b', disapearLine: 100, isDisapearLineLinkLift: false },
    ];
    expect(normalizeBeatorajaImages(covers, true).map((cover) => cover.isDisapearLineLinkLift)).toEqual([true, false]);
    expect(normalizeBeatorajaImages(covers)[0]?.isDisapearLineLinkLift).toBe(false);
  });

  it('coerces 1/0 into booleans for `isDisapearLineLinkLift` (JSON skin convention)', () => {
    const truthy = normalizeBeatorajaImages([
      { id: 'a', src: 0, x: 0, y: 0, w: 1, h: 1, disapearLine: 100, isDisapearLineLinkLift: 1 },
    ]);
    const falsy = normalizeBeatorajaImages([
      { id: 'b', src: 0, x: 0, y: 0, w: 1, h: 1, disapearLine: 100, isDisapearLineLinkLift: 0 },
    ]);
    expect(truthy[0]?.isDisapearLineLinkLift).toBe(true);
    expect(falsy[0]?.isDisapearLineLinkLift).toBe(false);
  });

  it('preserves authored animation / ref fields verbatim', () => {
    const out = normalizeBeatorajaImages([
      {
        id: 'bomb1-1',
        src: 10,
        x: 0,
        y: 0,
        w: 1810,
        h: 192,
        divx: 10,
        timer: 51,
        cycle: 160,
      },
    ]);
    expect(out[0]).toMatchObject({ id: 'bomb1-1', divx: 10, divy: 1, timer: 51, cycle: 160 });
  });

  it('preserves symbolic string source ids', () => {
    const out = normalizeBeatorajaImages([{ id: 'background', src: 'bg_src', x: 0, y: 0, w: 1280, h: 720 }]);
    expect(out[0]?.src).toBe('bg_src');
  });

  it('flattens conditional `if`/`values` blocks and attaches ifCodes', () => {
    const out = normalizeBeatorajaImages([
      { if: [920], values: [{ id: 'lane-bg', src: 7, x: 56, y: 0, w: 560, h: 80 }] },
    ]);
    expect(out[0].id).toBe('lane-bg');
    expect(out[0].ifCodes).toEqual([920]);
  });

  it('drops entries without an id', () => {
    expect(normalizeBeatorajaImages([{ src: 0, x: 0, y: 0, w: 1, h: 1 }])).toEqual([]);
  });

  it('coerces non-positive divx / divy back to 1', () => {
    const out = normalizeBeatorajaImages([
      { id: 5, divx: 0, divy: -2 },
      { id: 6, divx: 4.7, divy: 3.2 },
    ]);
    expect(out[0].divx).toBe(1);
    expect(out[0].divy).toBe(1);
    expect(out[1].divx).toBe(4);
    expect(out[1].divy).toBe(3);
  });
});

describe('imageFrameRect', () => {
  it('returns the source rect for the requested cell', () => {
    const image = normalizeBeatorajaImages([{ id: 0, src: 0, x: 0, y: 0, w: 200, h: 220, divy: 11 }])[0];
    expect(imageFrameRect(image, 0)).toEqual({ x: 0, y: 0, w: 200, h: 20 });
    expect(imageFrameRect(image, 5)).toEqual({ x: 0, y: 100, w: 200, h: 20 });
    expect(imageFrameRect(image, 10)).toEqual({ x: 0, y: 200, w: 200, h: 20 });
  });

  it('clamps the frame index to the last cell', () => {
    const image = normalizeBeatorajaImages([{ id: 0, src: 0, x: 0, y: 0, w: 200, h: 220, divy: 11 }])[0];
    expect(imageFrameRect(image, 100)).toEqual({ x: 0, y: 200, w: 200, h: 20 });
  });

  it('handles 2D cell grids', () => {
    const image = normalizeBeatorajaImages([{ id: 0, src: 0, x: 0, y: 0, w: 1810, h: 192, divx: 10 }])[0];
    expect(imageFrameRect(image, 0)).toEqual({ x: 0, y: 0, w: 181, h: 192 });
    expect(imageFrameRect(image, 9)).toEqual({ x: 1629, y: 0, w: 181, h: 192 });
  });
});

describe('imageFrameAt', () => {
  it('cycles through frames over the configured period', () => {
    const image = normalizeBeatorajaImages([
      { id: 0, src: 0, x: 0, y: 0, w: 1810, h: 192, divx: 10, timer: 51, cycle: 160 },
    ])[0];
    expect(imageFrameAt(image, 0)).toBe(0);
    expect(imageFrameAt(image, 80)).toBe(5);
    expect(imageFrameAt(image, 160)).toBe(0); // wraps to start at the period boundary
  });

  it('returns 0 when cycle is unset', () => {
    const image = normalizeBeatorajaImages([{ id: 0, src: 0, x: 0, y: 0, w: 8, h: 8 }])[0];
    expect(imageFrameAt(image, 1000)).toBe(0);
  });

  it('starts each cell on its exact millisecond', () => {
    const image = normalizeBeatorajaImages([{ id: 'x', src: 0, x: 0, y: 0, w: 100, h: 1, divx: 100, cycle: 100 }])[0];
    expect(Array.from({ length: 100 }, (_, ms) => imageFrameAt(image, ms))).toEqual(
      Array.from({ length: 100 }, (_, ms) => ms),
    );
  });

  it('animates every cell whatever len and ref are, as inside an imageset', () => {
    const image = normalizeBeatorajaImages([
      { id: 'x', src: 0, x: 0, y: 0, w: 60, h: 10, divx: 6, len: 3, ref: 370, cycle: 600 },
    ])[0];
    expect([0, 100, 200, 300, 400, 500, 600].map((ms) => imageFrameAt(image, ms))).toEqual([0, 1, 2, 3, 4, 5, 0]);
  });
});

describe('imageListIndex', () => {
  it('picks the image at the value, image 0 past the end, and none below 0', () => {
    expect([0, 1, 2, 11].map((value) => imageListIndex(value, 2))).toEqual([0, 1, 0, 0]);
    expect(imageListIndex(3, 4)).toBe(3);
    expect(imageListIndex(-1, 2)).toBeUndefined();
  });

  it('cuts a fraction off and reads a value that is no number as 0', () => {
    expect(imageListIndex(1.9, 3)).toBe(1);
    expect(Math.abs(imageListIndex(-0.5, 3)!)).toBe(0);
    expect(imageListIndex(Number.NaN, 3)).toBe(0);
    expect(imageListIndex(Number.POSITIVE_INFINITY, 3)).toBe(0);
  });
});

describe('imageRefFrame', () => {
  const make = (fields: Record<string, unknown>) =>
    normalizeBeatorajaImages([{ id: 1, src: 0, x: 0, y: 0, w: 300, h: 220, ...fields }])[0];

  it('picks the cell at the value when each group is one cell', () => {
    const image = make({ divy: 11, len: 11, ref: 370 });
    expect([0, 5, 10].map((value) => imageRefFrame(image, value, 0))).toEqual([0, 5, 10]);
  });

  it('shows group 0 for a value past the list and nothing for a negative one', () => {
    const lamp = make({ divy: 11, len: 11, ref: 370 });
    expect([11, 100, -1].map((value) => imageRefFrame(lamp, value, 0))).toEqual([0, 0, undefined]);
    const animated = make({ divx: 3, divy: 11, len: 11, ref: 370, cycle: 192 });
    expect([11, 100, -1].map((value) => imageRefFrame(animated, value, 64))).toEqual([1, 1, undefined]);
  });

  it('animates the cells of the group the value picks', () => {
    // A clear lamp of 11 rows, each a flash of three cells over 192 ms.
    const image = make({ divx: 3, divy: 11, len: 11, ref: 370, cycle: 192 });
    const times = [0, 63, 64, 128, 191, 192];
    expect(times.map((ms) => imageRefFrame(image, 0, ms))).toEqual([0, 0, 1, 2, 2, 0]);
    expect(times.map((ms) => imageRefFrame(image, 5, ms))).toEqual([15, 15, 16, 17, 17, 15]);
    expect(times.map((ms) => imageRefFrame(image, 10, ms))).toEqual([30, 30, 31, 32, 32, 30]);
  });

  it("stays on the group's first cell without a cycle", () => {
    const image = make({ divx: 2, divy: 11, len: 11, ref: 390 });
    expect([0, 1, 10].map((value) => imageRefFrame(image, value, 1000))).toEqual([0, 2, 20]);
  });

  it('never shows the cells left over by the division', () => {
    const image = make({ divx: 10, len: 3, ref: 370, cycle: 300 });
    expect([0, 1, 2, 3].map((value) => imageRefFrame(image, value, 299))).toEqual([2, 5, 8, 2]);
  });

  it('shows nothing when len is above the number of cells', () => {
    const image = make({ divx: 2, len: 3, ref: 370 });
    expect([0, 1, 2, 3].map((value) => imageRefFrame(image, value, 0))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('ignores the value and animates every cell when len is 1 or less', () => {
    for (const len of [undefined, 0, 1, -1]) {
      const image = make({ divx: 3, len, ref: 370, cycle: 300 });
      expect([0, 100, 200, 300].map((ms) => imageRefFrame(image, 2, ms))).toEqual([0, 1, 2, 0]);
      expect(imageRefFrame(image, -1, 100)).toBe(1);
      expect(imageRefFrame(make({ divx: 3, len, ref: 370 }), 2, 100)).toBe(0);
    }
  });
});

it('keeps an `act` written as a Lua function, which a click runs', () => {
  const parsed = evaluateBeatorajaLuaSkin({
    entry: new TextEncoder().encode('return { act = function() end }'),
    modules: [],
    skinConfig: {},
  });
  if (!parsed.ok) throw new Error('Expected a skin');
  const { act } = parsed.value as { act: unknown };
  const [entry] = normalizeBeatorajaImages([{ id: 'button', act }]);
  expect(entry!.actFunction).toBe(act);
  expect(entry!.act).toBe(0);
});
