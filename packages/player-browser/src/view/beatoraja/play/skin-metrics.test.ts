import type { BeatorajaSkin } from '@be-music/skin-beatoraja';
import { describe, expect, test } from 'vite-plus/test';
import {
  computeAuthoredLaneBottomYPixi,
  countJudgePlates,
  readJudgeComboMetrics,
  resolveJudgePlate,
} from './skin-metrics.ts';

describe('computeAuthoredLaneBottomYPixi', () => {
  test('takes the lowest lane bottom on screen (Y-up rects flipped to Pixi)', () => {
    const rects = [
      { x: 0, y: 200, w: 40, h: 500 },
      { x: 40, y: 150, w: 40, h: 550 },
    ];
    expect(computeAuthoredLaneBottomYPixi(rects, 720)).toBe(570);
    expect(computeAuthoredLaneBottomYPixi([], 720)).toBeUndefined();
  });
});

describe('countJudgePlates', () => {
  const judge = [
    { id: 'a', index: 0 },
    { id: 'b', index: 1 },
    { id: 'c', index: 2 },
  ];

  test('counts to the highest plate a destination names, inside a condition too', () => {
    const plates = (destination: unknown) => countJudgePlates({ judge, destination } as unknown as BeatorajaSkin);
    expect(plates([{ id: 'a' }])).toBe(1);
    expect(plates([{ id: 'a' }, { if: [920], values: [{ id: 'b' }] }])).toBe(2);
    expect(plates([{ id: 'c' }])).toBe(3);
    expect(plates([])).toBe(0);
    expect(countJudgePlates({} as BeatorajaSkin)).toBe(0);
  });
});

describe('resolveJudgePlate', () => {
  test('spreads the lanes over the plates the skin has', () => {
    const nine = (plates?: number) =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((lane) =>
        resolveJudgePlate({ side: 1, plate: lane <= 3 ? 1 : lane <= 6 ? 2 : 3, lane }, '9', plates),
      );
    expect(nine(1)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(nine(2)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2]);
    for (const plates of [3, 0, undefined]) expect(nine(plates)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    const second = { side: 2, plate: 2, lane: 1 } as const;
    expect([1, 2, 0].map((plates) => resolveJudgePlate(second, '14', plates))).toEqual([1, 2, 2]);
  });
});

describe('readJudgeComboMetrics', () => {
  test('reads each side digit width and the matching value space', () => {
    const skin = {
      judge: [
        { id: 2010, index: 0, numbers: [{ id: 'n1', dst: [{ w: 24 }] }] },
        { id: 2011, index: 1, numbers: [{ id: 'n2', dst: [{ w: 30 }] }] },
      ],
      destination: [{ id: 2010 }, { id: '2011' }],
      value: [{ id: 'n2', space: 4 }],
    } as unknown as BeatorajaSkin;
    expect(readJudgeComboMetrics(skin)).toEqual({ 1: { width: 24, space: 0 }, 2: { width: 30, space: 4 } });
  });

  test('reads the judge the skin draws, not another layout it declares, nor the third plate', () => {
    const skin = {
      judge: [
        { id: 'def', index: 0, numbers: [{ id: 'n1', dst: [{ w: 24 }] }] },
        { id: 'third', index: 2, numbers: [{ id: 'n1', dst: [{ w: 70 }] }] },
        { id: 'other', index: 0, numbers: [{ id: 'n1', dst: [{ w: 99 }] }] },
      ],
      destination: [{ id: 'def' }, { id: 'third' }],
    } as unknown as BeatorajaSkin;
    expect(readJudgeComboMetrics(skin)[1].width).toBe(24);
  });

  test("falls back to the default skin's 40 px digits", () => {
    expect(readJudgeComboMetrics({} as BeatorajaSkin)).toEqual({
      1: { width: 40, space: 0 },
      2: { width: 40, space: 0 },
    });
  });
});
