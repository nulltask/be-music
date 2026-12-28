import { describe, expect, test } from 'vite-plus/test';
import { synesthesiaText } from './copy.ts';

describe('synesthesiaText', () => {
  test('is English without a language', () => {
    expect(synesthesiaText(undefined).noChartSelected).toBe('No chart selected');
    expect(synesthesiaText(undefined).shown(6, 8)).toBe('6 shown / 8 charts');
  });

  test('has Japanese words', () => {
    const text = synesthesiaText('ja');
    expect(text.shown(6, 8)).toBe('6 件を表示 / 全 8 譜面');
    expect(text.sorted.RANK).toBe('順位順');
    expect(text.scope.FOLDERS).toBe('フォルダ');
    expect(text.search('abc')).toBe('検索: abc');
  });

  test('has every word in both languages', () => {
    expect(Object.keys(synesthesiaText('ja'))).toEqual(Object.keys(synesthesiaText('en')));
  });
});
