import { expect, test } from 'vite-plus/test';
import { selectionState } from './track-selection.ts';

test('tells all from some, however many are selected', () => {
  expect(selectionState(0, 3)).toEqual({ all: false, some: false });
  expect(selectionState(2, 3)).toEqual({ all: false, some: true });
  expect(selectionState(3, 3)).toEqual({ all: true, some: false });
  expect(selectionState(200, 200)).toEqual({ all: true, some: false });
  expect(selectionState(0, 0).all).toBe(false);
});
