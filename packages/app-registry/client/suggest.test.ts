import { expect, it } from 'vite-plus/test';
import { nextOption, parseSuggestions, searchable } from './suggest.ts';

it('reads the suggestions of a response and leaves out anything else', () => {
  expect(
    parseSuggestions({ items: [{ id: 'a', label: 'Song — Ann' }, { id: 1, label: 'x' }, null, { id: 'b' }] }),
  ).toEqual([{ id: 'a', label: 'Song — Ann' }]);
  expect(parseSuggestions(null)).toEqual([]);
  expect(parseSuggestions({ items: 'no' })).toEqual([]);
});

it('searches for typed text, not for nothing or a Release ID', () => {
  expect(searchable('song')).toBe(true);
  expect(searchable('  ')).toBe(false);
  expect(searchable('3f2504e0-4f89-11d3-9a0c-0305e82c3301')).toBe(false);
  expect(searchable(' 3F2504E0-4F89-11D3-9A0C-0305E82C3301 ')).toBe(false);
});

it('moves through the options and back to none past either end', () => {
  const walk = (step: 1 | -1) => {
    const seen = [-1];
    for (let move = 0; move < 4; move++) seen.push(nextOption(seen.at(-1)!, step, 3));
    return seen;
  };
  expect(walk(1)).toEqual([-1, 0, 1, 2, -1]);
  expect(walk(-1)).toEqual([-1, 2, 1, 0, -1]);
  expect(nextOption(0, 1, 1)).toBe(-1);
});
