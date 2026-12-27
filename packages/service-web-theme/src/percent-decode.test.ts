import { describe, expect, test } from 'vite-plus/test';
import { percentDecoded } from './percent-decode.ts';

describe('percentDecoded', () => {
  test('decodes once', () => {
    expect(percentDecoded('')).toBe('');
    expect(percentDecoded('a%2Fb%20%E3%81%82')).toBe('a/b あ');
    expect(percentDecoded('100%2525')).toBe('100%25');
  });

  test('has no text for a malformed escape', () => {
    for (const text of ['%', '100%', '%zz', '%E3%81']) expect(percentDecoded(text)).toBeUndefined();
  });
});
