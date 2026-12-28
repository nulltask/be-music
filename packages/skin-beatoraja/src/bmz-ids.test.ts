import { describe, expect, it } from 'vite-plus/test';
import { BMZ_NUM, BMZ_OP, BMZ_TEXT, BMZ_TIMER, isBMZIndexId, isBMZNumberId } from './bmz-ids.ts';
import { BEATORAJA_NUM, BEATORAJA_OP } from './runtime-ids.ts';

describe("bmz-player's ids", () => {
  it("take none of beatoraja's", () => {
    const ops = new Set<number>(Object.values(BEATORAJA_OP));
    const numbers = new Set<number>(Object.values(BEATORAJA_NUM));
    expect(Object.values(BMZ_OP).filter((id) => ops.has(id))).toEqual([]);
    expect(Object.values(BMZ_NUM).filter((id) => numbers.has(id))).toEqual([]);
  });

  it('tells the numbers, the ranges of the judge areas and the course stages included', () => {
    expect([1902, 19050, 19055, 19063, 19110, 19149, 19170].filter((id) => !isBMZNumberId(id))).toEqual([]);
    expect([160, 19056, 19109, BMZ_TEXT.CHART_TEXT, BMZ_TIMER.BPM_CHANGED].filter(isBMZNumberId)).toEqual([]);
  });

  it('tells the image indices from the other numbers', () => {
    expect(isBMZIndexId(BMZ_NUM.RULE)).toBe(true);
    expect(isBMZIndexId(BMZ_NUM.TARGET_GREEN_NUMBER)).toBe(false);
  });
});
