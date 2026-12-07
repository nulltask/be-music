import { describe, expect, test } from 'vite-plus/test';
import { Problem } from '../http/problem.ts';
import { run, target } from './rpc.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';

describe('run', () => {
  test('answers the value, or a problem as a result', async () => {
    expect(await run('sub-1', async () => 3)).toEqual({ ok: true, value: 3 });
    expect(await run('sub-1', async () => target('user', ID))).toEqual({
      ok: false,
      status: 404,
      code: 'not-found',
      detail: 'No such subscription target.',
    });
    expect(await run('', async () => 3)).toMatchObject({ ok: false, status: 400 });
    expect(await run('a b', async () => 3)).toMatchObject({ ok: false, status: 400 });
    await expect(run('sub-1', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  test('target accepts the subscribable kinds', () => {
    expect(target('compilation', ID)).toEqual(['compilation', ID]);
    expect(() => target('artist', 'nope')).toThrow(Problem);
  });
});
