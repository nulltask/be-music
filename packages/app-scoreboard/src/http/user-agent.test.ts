import { describe, expect, test } from 'vite-plus/test';
import { submittingUserAgent, USER_AGENT_MAX_LENGTH } from './user-agent.ts';

describe('submittingUserAgent', () => {
  test('returns the header as sent', () => {
    expect(submittingUserAgent(new Headers({ 'user-agent': 'Mozilla/5.0 (iPad)' }))).toBe('Mozilla/5.0 (iPad)');
  });

  test('returns undefined for a missing or blank header', () => {
    expect(submittingUserAgent(new Headers())).toBeUndefined();
    expect(submittingUserAgent(new Headers({ 'user-agent': ' ' }))).toBeUndefined();
  });

  test('cuts an overlong header', () => {
    const headers = new Headers({ 'user-agent': 'x'.repeat(USER_AGENT_MAX_LENGTH + 1) });
    expect(submittingUserAgent(headers)).toHaveLength(USER_AGENT_MAX_LENGTH);
  });
});
