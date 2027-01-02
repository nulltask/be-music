import { expect, test } from 'vite-plus/test';
import { breakable, ellipsize, fitLines } from './text-layout.ts';

/** Every character is as wide as the size. */
const measure = (text: string, size: number) => Array.from(text).length * size;

test('ellipsize cuts only what is too wide', () => {
  expect(ellipsize(measure, 'abcd', 10, 40)).toBe('abcd');
  expect(ellipsize(measure, 'ab cde', 10, 40)).toBe('ab…');
});

test('breakable keeps words whole and breaks Japanese between characters, not before punctuation', () => {
  expect(breakable('two words')).toEqual(['two ', 'words']);
  expect(breakable('響き、「音」だ')).toEqual(['響', 'き、', '「音」', 'だ']);
  expect(breakable('A曲B')).toEqual(['A', '曲', 'B']);
});

test('fitLines takes the largest size that fits', () => {
  const options = { maxWidth: 100, maxLines: 2, maxSize: 20, minSize: 10 };
  expect(fitLines(measure, 'abc', options)).toEqual({ lines: ['abc'], size: 20 });
  expect(fitLines(measure, 'abcde fghij', options)).toEqual({ lines: ['abcde', 'fghij'], size: 20 });
  expect(fitLines(measure, 'abcdefgh', options)).toEqual({ lines: ['abcdefgh'], size: 12 });
});

test('fitLines makes text that nearly fits on one line smaller instead of wrapping it', () => {
  const options = { maxWidth: 100, maxLines: 2, maxSize: 20, minSize: 10, oneLineSize: 16 };
  expect(fitLines(measure, '響響響響響響', options)).toEqual({ lines: ['響響響響響響'], size: 16 });
  expect(fitLines(measure, 'abcd f', options)).toEqual({ lines: ['abcd f'], size: 16 });
  expect(fitLines(measure, '響響響響響響響', options)).toEqual({ lines: ['響響響響響', '響響'], size: 20 });
});

test('fitLines cuts what does not fit at the smallest size', () => {
  const options = { maxWidth: 50, maxLines: 2, maxSize: 10, minSize: 10 };
  expect(fitLines(measure, 'aaaa bbbb cccc', options)).toEqual({ lines: ['aaaa', 'bbbb…'], size: 10 });
  expect(fitLines(measure, 'abcdefgh', options)).toEqual({ lines: ['abcd…'], size: 10 });
});
