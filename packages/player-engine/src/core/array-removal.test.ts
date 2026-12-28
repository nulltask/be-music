import { expect, test } from 'vite-plus/test';
import { removeInPlace } from './array-removal.ts';

test('removeInPlace takes the picked items out of the same array and keeps the order of the others', () => {
  const items = [1, 2, 3, 4, 5, 6];
  const asked: number[] = [];
  removeInPlace(items, (item) => {
    asked.push(item);
    return item % 3 === 0 || item === 1;
  });
  expect(items).toEqual([2, 4, 5]);
  // Each item is asked about once, from the last to the first.
  expect(asked).toEqual([6, 5, 4, 3, 2, 1]);
});

test('removeInPlace removes all, none, or from an empty array', () => {
  const all = [1, 2];
  removeInPlace(all, () => true);
  expect(all).toEqual([]);
  const none = [1, 2];
  removeInPlace(none, () => false);
  expect(none).toEqual([1, 2]);
  const empty: number[] = [];
  removeInPlace(empty, () => true);
  expect(empty).toEqual([]);
});
