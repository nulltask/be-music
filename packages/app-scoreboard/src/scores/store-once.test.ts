import { describe, expect, test } from 'vite-plus/test';
import { storeOnce } from './store-once.ts';

describe('storeOnce', () => {
  const submission = (store: () => Promise<string>, stored?: { id: string; answer: string }) => {
    const deleted: unknown[] = [];
    return {
      deleted,
      run: () =>
        storeOnce({
          id: 'mine',
          store,
          findStored: async () => stored,
          blobs: { delete: async (key) => void deleted.push(key) },
          replayKey: 'replays/mine',
        }),
    };
  };
  const fail = () => Promise.reject(new Error('D1 failed'));

  test('answers what it stored', async () => {
    const { run, deleted } = submission(async () => 'rows');
    expect(await run()).toEqual({ rows: 'rows' });
    expect(deleted).toEqual([]);
  });

  test('answers what another request stored, and drops its own replay', async () => {
    const { run, deleted } = submission(fail, { id: 'theirs', answer: 'stored' });
    expect(await run()).toEqual({ stored: 'stored' });
    expect(deleted).toEqual(['replays/mine']);
  });

  test('keeps its replay when its own row was stored and only the answer was lost', async () => {
    const { run, deleted } = submission(fail, { id: 'mine', answer: 'stored' });
    expect(await run()).toEqual({ stored: 'stored' });
    expect(deleted).toEqual([]);
  });

  test('throws a failure that stored nothing', async () => {
    const { run, deleted } = submission(fail);
    await expect(run()).rejects.toThrow('D1 failed');
    expect(deleted).toEqual([]);
  });
});
