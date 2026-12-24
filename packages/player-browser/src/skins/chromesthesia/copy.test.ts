import { describe, expect, it } from 'vite-plus/test';
import { formatBreadcrumb, screenText } from './copy.ts';

describe('screenText', () => {
  it('counts what the list shows in each language, English by default', () => {
    expect(screenText('en').shown(3, 72)).toBe('3 shown / 72 charts');
    expect(screenText('ja').shown(3, 72)).toBe('3 件を表示 / 全 72 譜面');
    expect(screenText(undefined)).toBe(screenText('en'));
  });
});

describe('formatBreadcrumb', () => {
  const text = screenText('en');

  it('names the library at its root, and each folder in order below it', () => {
    expect(formatBreadcrumb([], undefined, '', text)).toBe('Library');
    expect(formatBreadcrumb(['BMS', 'Artist', 'Album'], 'Album', '', text)).toBe('Library › BMS › Artist › Album');
  });

  it('adds a search as one more step inside its folder', () => {
    expect(formatBreadcrumb(['譜面'], '譜面', 'abc', screenText('ja'))).toBe('ライブラリ › 譜面 › 検索: abc');
  });

  it('falls back to the folder’s own name without a path', () => {
    expect(formatBreadcrumb(undefined, 'fixtures', '', text)).toBe('Library › fixtures');
  });
});
