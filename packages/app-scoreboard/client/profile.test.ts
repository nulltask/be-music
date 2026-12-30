import { describe, expect, test } from 'vite-plus/test';
import { clientMessages } from './messages.ts';
import { centerSquare, describeAccountError } from './profile.ts';

describe('describeAccountError', () => {
  test('explains each error the account API answers', () => {
    expect(describeAccountError('invalid-handle', 'format')).toBe(
      'Use 3–15 English letters, digits or underscores (_).',
    );
    expect(describeAccountError('invalid-handle', 'reserved')).toBe(
      'This handle is unavailable. Enter a different handle.',
    );
    expect(describeAccountError('invalid-display-name', 'length')).toBe(
      'Enter a display name of 32 characters or fewer.',
    );
    expect(describeAccountError('handle-taken')).toBe('This handle is already in use. Enter a different handle.');
    expect(describeAccountError('not-your-score')).toBe('You can only change visibility settings for your own plays.');
    expect(describeAccountError('unsupported-image')).toBe('Choose a PNG, JPEG or WebP image.');
    expect(describeAccountError('unknown-code')).toBe('An unexpected error occurred. Please try again.');
    expect(describeAccountError('http-500')).toBe('The service is temporarily unavailable. Please try again later.');
  });

  test.each(['en', 'ja'])('explains rival and event errors in %s', (language) => {
    const messages = clientMessages(language);
    const m = messages.errors;
    for (const [code, expected] of Object.entries({
      'invalid-event-title': m.eventTitle,
      'invalid-event-description': m.eventDescription,
      'invalid-event-ruleset': m.eventRuleset,
      'invalid-event-period': m.eventPeriod,
      'invalid-event-charts': m.eventCharts,
      'account-required': m.accountRequired,
      'event-limit': m.eventLimit,
      'event-closed': m.eventClosed,
      'event-full': m.eventFull,
      'rivals-not-allowed': m.rivalsNotAllowed,
      'rival-limit': m.rivalLimit,
      'invalid-rival-order': m.rivalOrderStale,
      'rival-order-stale': m.rivalOrderStale,
      'cannot-rival-yourself': m.cannotRivalSelf,
      'cannot-block-yourself': m.cannotBlockSelf,
      'not-found': m.notFound,
    }))
      expect(describeAccountError(code, undefined, messages)).toBe(expected);
    expect(describeAccountError('invalid-event-charts', 'abc', messages)).toBe(m.eventChartUnknown('abc'));
  });

  test('answers in the page language', () => {
    const ja = clientMessages('ja');
    expect(describeAccountError('handle-taken', undefined, ja)).toBe(
      'このユーザー名はすでに使用されています。別のユーザー名を入力してください。',
    );
    expect(describeAccountError('http-500', undefined, ja)).toBe(
      '一時的にサービスを利用できません。しばらくしてから、もう一度お試しください。',
    );
  });
});

describe('clientMessages', () => {
  test('picks Japanese for ja and its regional tags, English otherwise', () => {
    expect(clientMessages('ja').linkCopied).toBe('リンクをコピーしました。');
    expect(clientMessages('ja-JP').linkCopied).toBe('リンクをコピーしました。');
    expect(clientMessages('en').linkCopied).toBe('Link copied.');
    expect(clientMessages('fr').linkCopied).toBe('Link copied.');
    expect(clientMessages('').linkCopied).toBe('Link copied.');
  });
});

describe('centerSquare', () => {
  test('keeps the largest centred square', () => {
    expect(centerSquare(400, 300)).toEqual({ x: 50, y: 0, size: 300 });
    expect(centerSquare(300, 401)).toEqual({ x: 0, y: 50, size: 300 });
    expect(centerSquare(256, 256)).toEqual({ x: 0, y: 0, size: 256 });
  });
});
