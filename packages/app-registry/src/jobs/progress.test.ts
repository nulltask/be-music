import { describe, expect, test } from 'vite-plus/test';
import { JOB_STAGES, jobProgressOf, PROGRESS_WRITE_MS, progressReporter, sequencedProgress } from './progress.ts';
import type { ClaimedJob, JobRunner } from './runner.ts';

describe('jobProgressOf', () => {
  test('reads what a running job reported', () => {
    expect(jobProgressOf({ stage: 'convert', done: 3, total: 8 })).toEqual({ stage: 'convert', done: 3, total: 8 });
  });

  test('keeps the count inside the stage', () => {
    expect(jobProgressOf({ stage: 'read', done: 9, total: 4 })).toEqual({ stage: 'read', done: 4, total: 4 });
    expect(jobProgressOf({ stage: 'read', done: -1, total: 4 })).toEqual({ stage: 'read', done: 0, total: 4 });
  });

  test('is undefined for anything else the column holds', () => {
    expect(jobProgressOf({})).toBeUndefined();
    expect(jobProgressOf(null)).toBeUndefined();
    expect(jobProgressOf({ lastError: 'It failed.' })).toBeUndefined();
    expect(jobProgressOf({ reason: 'superseded' })).toBeUndefined();
    expect(jobProgressOf({ profiles: ['native-original'], charts: 1, blobs: 2, bytes: 3 })).toBeUndefined();
    expect(jobProgressOf({ stage: 'unknown', done: 1, total: 2 })).toBeUndefined();
    expect(jobProgressOf({ stage: 'read', done: '1', total: 2 })).toBeUndefined();
    expect(jobProgressOf({ stage: 'read', done: 1, total: Number.NaN })).toBeUndefined();
  });

  test('knows every stage of both kinds of job', () => {
    for (const stage of [...JOB_STAGES.scan, ...JOB_STAGES.prepare]) {
      expect(jobProgressOf({ stage, done: 0, total: 1 })?.stage).toBe(stage);
    }
  });
});

describe('progressReporter', () => {
  const job: ClaimedJob = { id: 'job-1', draft_id: 'draft-1', generation: 1, attempts: 2, kind: 'prepare' };
  /** A runner whose database records the writes, on a clock the test moves. */
  function fakeRunner(fail = false) {
    const writes: { sql: string; binds: unknown[] }[] = [];
    const clock = { now: 1000 };
    const DB = {
      prepare: (sql: string) => ({
        bind: (...binds: unknown[]) => ({
          run: async () => {
            if (fail) throw new Error('The database is away.');
            writes.push({ sql, binds });
          },
        }),
      }),
    };
    return { writes, clock, runner: { env: { DB }, now: () => clock.now } as unknown as JobRunner };
  }

  test('writes a new stage at once, guarded by the attempt that runs the job', async () => {
    const { writes, runner } = fakeRunner();
    await progressReporter(runner, job)('store', 0, 12);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.sql).toContain(`state = 'running' and attempts = ?3`);
    expect(writes[0]!.binds).toEqual(['job-1', JSON.stringify({ stage: 'store', done: 0, total: 12 }), 2]);
  });

  test('writes the same stage again only after a while', async () => {
    const { writes, clock, runner } = fakeRunner();
    const report = progressReporter(runner, job);
    await report('store', 0, 12);
    clock.now += PROGRESS_WRITE_MS - 1;
    await report('store', 5, 12);
    expect(writes).toHaveLength(1);
    clock.now += 1;
    await report('store', 6, 12);
    expect(writes.map((write) => JSON.parse(write.binds[1] as string).done)).toEqual([0, 6]);
    await report('convert', 0, 3);
    expect(writes).toHaveLength(3);
  });

  test('drops a write that fails', async () => {
    const { runner } = fakeRunner(true);
    await expect(progressReporter(runner, job)('store', 0, 1)).resolves.toBeUndefined();
  });
});

describe('sequencedProgress', () => {
  test('writes the stages that run side by side one after another, in their order', async () => {
    const written: string[] = [];
    const stages = sequencedProgress(
      async (stage, done, total) => {
        written.push(`${stage} ${done}/${total}`);
      },
      ['archive', 'bemuse', 'video'],
    );
    await stages.report('bemuse', 1, 4);
    await stages.report('archive', 1, 2);
    await stages.report('video', 0.5, 1);
    stages.finish('archive');
    await stages.report('video', 0.6, 1);
    await stages.report('bemuse', 3, 4);
    stages.finish('bemuse');
    await stages.report('video', 0.9, 1);
    // A stage outside the order is written as it comes.
    await stages.report('manifest', 0, 1);
    expect(written).toEqual(['archive 1/2', 'bemuse 3/4', 'video 0.9/1', 'manifest 0/1']);
  });
});
