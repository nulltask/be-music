import type { LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { countLR2JudgeRegions, resolveBeatorajaJudgeTimers, resolveLR2JudgeRegion } from './judge-regions.ts';

const PLATES = { perfect: {} } as LR2Skin['judges'];

describe('countLR2JudgeRegions', () => {
  const skin = (dialect: LR2Skin['dialect'], judges2P: object, judges3P?: object) =>
    ({ dialect, judges2P, ...(judges3P ? { judges3P } : {}) }) as LR2Skin;

  test('splits the judgments of a 9-key play by the places the skin declares', () => {
    expect(countLR2JudgeRegions(skin('beatoraja', PLATES, PLATES), '9')).toBe(3);
    expect(countLR2JudgeRegions(skin('beatoraja', PLATES, {}), '9')).toBe(2);
    expect(countLR2JudgeRegions(skin('beatoraja', {}), '9')).toBe(1);
  });

  test('keeps one place a player on an LR2 skin and in every other key mode', () => {
    expect(countLR2JudgeRegions(skin('lr2', PLATES), '9')).toBe(1);
    expect(countLR2JudgeRegions(skin('beatoraja', PLATES), '14')).toBe(1);
  });
});

describe('resolveLR2JudgeRegion', () => {
  test('gives each place an equal share of the nine lanes', () => {
    const regions = (count: number) =>
      Array.from({ length: 9 }, (_, i) => resolveLR2JudgeRegion(i + 1, count)[0]).join('');
    expect(regions(3)).toBe('111222333');
    expect(regions(2)).toBe('111112222');
    expect(regions(1)).toBe('111111111');
  });
});

describe('resolveBeatorajaJudgeTimers', () => {
  test("starts the place's judgment and combo timers", () => {
    const { start, stop } = resolveBeatorajaJudgeTimers('2P', 2, 40);
    expect([...start]).toEqual([
      [47, 40],
      [447, 40],
    ]);
    expect(stop).toEqual([]);
  });

  test('puts out the other combos with three places', () => {
    const { start, stop } = resolveBeatorajaJudgeTimers('3P', 3, 40);
    expect([...start.keys()]).toEqual([247, 448]);
    expect(stop).toEqual([446, 447]);
  });
});
