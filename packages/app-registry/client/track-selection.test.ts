import { expect, test } from 'vite-plus/test';
import { selectionState } from './track-selection.ts';

test('tells all from some, and a selection that one change cannot take', () => {
  expect(selectionState(0, 3, 50)).toEqual({ all: false, some: false, overLimit: false });
  expect(selectionState(2, 3, 50)).toEqual({ all: false, some: true, overLimit: false });
  expect(selectionState(3, 3, 50)).toEqual({ all: true, some: false, overLimit: false });
  expect(selectionState(50, 50, 50).overLimit).toBe(false);
  expect(selectionState(51, 60, 50).overLimit).toBe(true);
  expect(selectionState(0, 0, 50).all).toBe(false);
});
