import { describe, expect, test } from 'vite-plus/test';
import { resolveGaugeBorders, resolveGaugeClearPercent } from './gauge-clear.ts';

describe('resolveGaugeClearPercent', () => {
  test('answers each ruleset’s own border', () => {
    expect(resolveGaugeClearPercent('lr2', 'GROOVE', '7K')).toBe(80);
    expect(resolveGaugeClearPercent('lr2', 'EASY', '7K')).toBe(80);
    expect(resolveGaugeClearPercent('____', 'ASSISTED-EASY', '7K')).toBe(60);
    expect(resolveGaugeClearPercent('beatoraja', 'ASSIST-EASY', '7K')).toBe(60);
    expect(resolveGaugeClearPercent('plugout', 'NORMAL', '7K')).toBeGreaterThan(0);
  });

  test('follows beatoraja’s table for the lane mode, as a share of the gauge’s maximum', () => {
    expect(resolveGaugeClearPercent('beatoraja', 'NORMAL', '7K')).toBe(80);
    expect(resolveGaugeClearPercent('beatoraja', 'NORMAL', '5K')).toBe(75);
    // PMS clears at 85 of 120.
    expect(resolveGaugeClearPercent('beatoraja', 'NORMAL', '9K')).toBeCloseTo(70.833, 3);
  });

  test('has none for a survival gauge, or for a gauge the source lacks', () => {
    for (const id of ['HARD', 'EX-HARD', 'DEATH', 'DEATH-CORRECTED', 'P-ATTACK', 'G-ATTACK']) {
      expect(resolveGaugeClearPercent('lr2', id, '7K')).toBeUndefined();
    }
    expect(resolveGaugeClearPercent('beatoraja', 'HAZARD', '7K')).toBeUndefined();
    expect(resolveGaugeClearPercent('beatoraja', 'GROOVE', '7K')).toBeUndefined();
    expect(resolveGaugeClearPercent('lr2', 'COURSE', '7K')).toBeUndefined();
  });
});

describe('resolveGaugeBorders', () => {
  test('lists the maximum and the border of every gauge of the source', () => {
    const survival = { max: 100, border: 0 };
    // GROOVE, HARD, EX-HARD, DEATH, EASY and ASSIST EASY, in beatoraja's table for 9 keys and for 7.
    expect(resolveGaugeBorders('beatoraja', '9').filter(({ border }) => border > 0)).toEqual(
      expect.arrayContaining([
        { max: 120, border: 85 },
        { max: 120, border: 65 },
      ]),
    );
    expect(resolveGaugeBorders('beatoraja', '7')).toEqual(
      expect.arrayContaining([{ max: 100, border: 80 }, { max: 100, border: 60 }, survival]),
    );
    expect(resolveGaugeBorders('lr2', '7')).toEqual(expect.arrayContaining([{ max: 100, border: 80 }, survival]));
  });
});
