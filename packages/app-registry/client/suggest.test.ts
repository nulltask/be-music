import { expect, it } from 'vite-plus/test';
import { parseSuggestions, searchable } from './suggest.ts';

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
