import { expect, test } from 'vite-plus/test';
import { loadFontPack } from './node.ts';

const fonts = await loadFontPack();

test('measure adds up the advance widths', () => {
  expect(fonts.measure('響き', 50)).toBe(100);
  expect(fonts.measure('AB', 100)).toBeCloseTo(fonts.measure('A', 100) + fonts.measure('B', 100));
  expect(fonts.measure('', 50)).toBe(0);
});

test('drawable composes, joins lines and drops what has no glyph', () => {
  expect(fonts.drawable(' か\u3099\n🎹  A\u0000 ')).toBe('が A');
});

test('runs keep to one family each, spaces with the run before', () => {
  expect(fonts.runs('Air 響き A')).toEqual([
    { family: 'Inter Tight', text: 'Air ' },
    { family: 'Noto Sans JP', text: '響き ' },
    { family: 'Inter Tight', text: 'A' },
  ]);
});

test('filesFor gives only the fonts the text needs', () => {
  expect(fonts.filesFor('Air')).toHaveLength(1);
  expect(fonts.filesFor('Air 響').length).toBe(2);
  expect(fonts.filesFor('')).toEqual([]);
});
