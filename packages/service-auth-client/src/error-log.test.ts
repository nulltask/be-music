import { expect, test } from 'vite-plus/test';
import { errorReason, loggableError } from './error-log.ts';

/** As Drizzle builds its `DrizzleQueryError`. */
function queryError(query: string, params: unknown[], cause?: Error): Error {
  return Object.assign(new Error(`Failed query: ${query}\nparams: ${params.join(',')}`, { cause }), { query, params });
}

test('a failed query is logged without its parameters, with its frames and its cause', () => {
  const cause = new Error('D1_ERROR: no such table');
  const error = queryError('select * from session where token = ?', ['secret-token', 'player@example.com'], cause);
  const logged = loggableError(error) as Error;
  expect(logged).toBeInstanceOf(Error);
  expect(logged.message).toBe('Failed query: select * from session where token = ?');
  expect(logged.cause).toBe(cause);
  expect(logged.stack).toContain('error-log.test.ts');
  expect(logged.stack).not.toMatch(/secret-token|player@example\.com/);
  expect(Object.keys(logged)).not.toContain('params');
});

test('a failed query that caused another error loses its parameters too', () => {
  const error = new TypeError('The page failed', { cause: queryError('select ?', ['secret-token']) });
  const logged = loggableError(error) as Error;
  expect(logged.name).toBe('TypeError');
  expect(logged.message).toBe('The page failed');
  expect((logged.cause as Error).message).toBe('Failed query: select ?');
  expect((logged.cause as Error).stack).not.toContain('secret-token');
});

test('any other error is logged as it is', () => {
  const error = new Error('broken', { cause: new Error('why') });
  expect(loggableError(error)).toBe(error);
  expect(loggableError('text')).toBe('text');
});

test('the reason of an expected failure is one line of messages, without a stack or parameters', () => {
  const error = new Error('Accounts did not answer', { cause: queryError('select\n  ?', ['secret-token']) });
  expect(errorReason(error)).toBe('Accounts did not answer: Failed query: select ?');
  expect(errorReason(new TypeError())).toBe('TypeError');
  expect(errorReason('text')).toBe('unknown');
  const loop = new Error('again');
  loop.cause = loop;
  expect(errorReason(loop)).toBe('again');
});
