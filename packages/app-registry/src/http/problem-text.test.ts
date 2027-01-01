import { describe, expect, test } from 'vite-plus/test';
import { problemExplanation, problemText, problemTitle } from './problem-text.ts';

describe('problemText', () => {
  test('explains a known code in each language and nothing for an unknown one', () => {
    expect(problemText('en', 'not-found')).toBe('The link may be wrong, or the page may not be public.');
    expect(problemText('ja', 'intake-paused')).toContain('受け付けていません');
    expect(problemText('ja', 'no-such-code')).toBeUndefined();
  });
});

describe('problemExplanation', () => {
  const issues = [{ path: 'reason', message: 'maintenance' }];

  test('adds the operator’s reason to a paused intake, and to nothing else', () => {
    expect(problemExplanation('ja', { code: 'intake-paused', issues })).toMatch(/お試しください。理由: maintenance$/);
    expect(problemExplanation('en', { code: 'intake-paused', issues })).toMatch(/ Reason: maintenance$/);
    expect(problemExplanation('en', { code: 'intake-paused' })).toBe(problemText('en', 'intake-paused'));
    expect(problemExplanation('en', { code: 'invalid-body', issues })).toBe(problemText('en', 'invalid-body'));
    expect(problemExplanation('en', {})).toBeUndefined();
  });
});

describe('problemTitle', () => {
  const problem = (code: string, status: number) => ({ code, status });

  test('says whether a page did not open or a form did not go through', () => {
    expect(problemTitle('ja', problem('not-found', 404), 'page')).toBe('ページが見つかりません');
    expect(problemTitle('ja', problem('not-found', 404), 'form')).toBe('操作を完了できませんでした');
    expect(problemTitle('en', problem('internal', 500), 'page')).toBe('Couldn’t open the page');
    expect(problemTitle('en', problem('conflict', 409), 'form')).toBe('Couldn’t complete that');
  });

  test('names what the Account needs, whatever was asked', () => {
    expect(problemTitle('en', problem('sign-in-required', 401), 'form')).toBe('Sign in to continue');
    expect(problemTitle('ja', problem('account-required', 403), 'page')).toBe('アカウントの設定が必要です');
  });
});
