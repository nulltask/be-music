import { describe, expect, test } from 'vite-plus/test';
import { problemText, problemTitle } from './problem-text.ts';

describe('problemText', () => {
  test('explains a known code in each language and nothing for an unknown one', () => {
    expect(problemText('en', 'not-found')).toBe('There is no such page, or you cannot see it.');
    expect(problemText('ja', 'intake-paused')).toContain('受け付けていません');
    expect(problemText('ja', 'no-such-code')).toBeUndefined();
  });
});

describe('problemTitle', () => {
  test('names the kind of trouble by its status', () => {
    expect(problemTitle('ja', 404)).toBe('見つかりません');
    expect(problemTitle('en', 409)).toBe('Could not be done');
    expect(problemTitle('en', 429)).toBe('Try again later');
    expect(problemTitle('ja', 500)).toBe('エラー');
    expect(problemTitle('en', 400)).toBe('Not accepted');
  });
});
