import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { termsBody, termsVersionLabel } from './terms-pages.ts';

describe('a terms version', () => {
  test('that is a date reads as that day, in each language', () => {
    expect(termsVersionLabel('2027-01-01', 'ja')).toBe('2027年1月1日版');
    expect(termsVersionLabel('2027-01-01', 'en')).toBe('January 1, 2027');
  });

  test('that is not a date reads as it was recorded', () => {
    expect(termsVersionLabel('draft-2', 'en')).toBe('draft-2');
    expect(termsVersionLabel('2027-13-40', 'en')).toBe('2027-13-40');
  });
});

test('the terms have the same sections and items in both languages', () => {
  const shape = (locale: 'en' | 'ja') => {
    const page = renderHTML(termsBody(locale, '2027-01-01'));
    return [...page.matchAll(/<(h2|li)\b/g)].map((match) => match[1]);
  };
  expect(shape('ja')).toEqual(shape('en'));
  expect(shape('en').filter((tag) => tag === 'h2')).toHaveLength(5);
});
