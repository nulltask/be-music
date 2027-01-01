import { afterEach, expect, test, vi } from 'vite-plus/test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { logAuthMessage } from './auth-log.ts';

afterEach(() => vi.restoreAllMocks());

test('a failed query that Better Auth logs does not show its parameters', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const cause = new Error('D1_ERROR: network connection lost');
  const error = new DrizzleQueryError('select * from session where token = ?', ['secret-token'], cause);
  logAuthMessage('error', 'INTERNAL_SERVER_ERROR', error);
  logAuthMessage('error', error.message);
  logAuthMessage('error', error);
  const logged = log.mock.calls.flat().map((value) => (value instanceof Error ? value.stack : String(value)));
  expect(logged.join('\n')).not.toContain('secret-token');
  expect(log.mock.calls[0]?.[2]).toMatchObject({
    message: 'Failed query: select * from session where token = ?',
    cause,
  });
  expect(log.mock.calls[1]).toEqual(['[Better Auth]', 'Failed query: select * from session where token = ?']);
});

test('the level and other messages stay as they are', () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  logAuthMessage('warn', 'A plugin replaces an endpoint', 1);
  expect(log).toHaveBeenCalledWith('[Better Auth]', 'A plugin replaces an endpoint', 1);
});
