import { describe, expect, it } from 'vite-plus/test';
import { beatorajaDigitCellCount, beatorajaDigitCellRect, beatorajaDigitFrameAt } from './digit-sheet.ts';

describe('beatorajaDigitCellCount', () => {
  it('counts the cells of the grid, one at least each way', () => {
    expect(beatorajaDigitCellCount({ divx: 12, divy: 2 })).toBe(24);
    expect(beatorajaDigitCellCount({ divx: 0, divy: 5 })).toBe(5);
  });
});

describe('beatorajaDigitCellRect', () => {
  it('counts the cells of a frame row by row, wherever the rows break', () => {
    const grid = { x: 100, y: 50, w: 52, h: 60, divx: 5, divy: 4 };
    const sheet = { size: 10, frames: 2 };
    // A cell is a whole number of pixels wide.
    expect(beatorajaDigitCellRect(grid, sheet, 0, 4)).toEqual({ x: 140, y: 50, w: 10, h: 15 });
    expect(beatorajaDigitCellRect(grid, sheet, 0, 7)).toEqual({ x: 120, y: 65, w: 10, h: 15 });
    expect(beatorajaDigitCellRect(grid, sheet, 1, 7)).toEqual({ x: 120, y: 95, w: 10, h: 15 });
  });

  it('keeps the frame within the strip', () => {
    const grid = { x: 0, y: 0, w: 100, h: 20, divx: 10, divy: 2 };
    const sheet = { size: 10, frames: 2 };
    expect(beatorajaDigitCellRect(grid, sheet, 9, 0).y).toBe(10);
    expect(beatorajaDigitCellRect(grid, sheet, -1, 0).y).toBe(0);
    expect(beatorajaDigitCellRect(grid, sheet, Number.NaN, 0).y).toBe(0);
    expect(beatorajaDigitCellRect(grid, { size: 24, frames: 0 }, 1, 0).y).toBe(0);
  });
});

describe('beatorajaDigitFrameAt', () => {
  it('goes through the frames once a cycle', () => {
    const at = (elapsedMs: number): number => beatorajaDigitFrameAt({ size: 10, frames: 3 }, 120, elapsedMs);
    expect([0, 39, 40, 80, 119, 120, 170].map(at)).toEqual([0, 0, 1, 2, 2, 0, 1]);
    expect([-1, Number.NaN].map(at)).toEqual([0, 0]);
  });

  it('stays on the first without a cycle or another frame', () => {
    expect(beatorajaDigitFrameAt({ size: 10, frames: 3 }, 0, 80)).toBe(0);
    expect(beatorajaDigitFrameAt({ size: 10, frames: 1 }, 120, 80)).toBe(0);
  });
});
