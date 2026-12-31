import { describe, expect, test } from 'vite-plus/test';
import { containerNotStarted, unknownRecipe } from '../convert/failures.ts';
import type { Env } from '../env.ts';
import {
  concurrencyLimit,
  isPassingFailure,
  JobStoppedError,
  JOB_LEASE_MS,
  JOB_RETRY_DELAYS_MS,
  jobRetryDelay,
  leaseKeeper,
  type ClaimedJob,
  type JobRunner,
} from './runner.ts';

/** A runner on a hand-set clock whose database counts lease renewals; `held` says whether the job is still this run's. */
function leaseRunner() {
  const state = { clock: 0, renewals: 0, held: true };
  const DB = {
    prepare: () => ({
      bind: () => ({
        run: async () => {
          state.renewals += 1;
          await new Promise((resolve) => setTimeout(resolve, 5));
          return { meta: { changes: state.held ? 1 : 0 } };
        },
      }),
    }),
  };
  const runner: JobRunner = {
    env: { DB } as unknown as Env,
    now: () => state.clock,
    randomBytes: (length) => new Uint8Array(length),
  };
  return { runner, state };
}

const job: ClaimedJob = { id: 'job', draft_id: 'draft', generation: 1, attempts: 1, kind: 'scan' };

describe('leaseKeeper', () => {
  test('renews the lease once a third of it has passed, once for the items handled at the same time', async () => {
    const { runner, state } = leaseRunner();
    const keepLease = leaseKeeper(runner, job);
    await keepLease();
    expect(state.renewals).toBe(0);
    state.clock = JOB_LEASE_MS / 3;
    await Promise.all(Array.from({ length: 6 }, keepLease));
    expect(state.renewals).toBe(1);
    await keepLease();
    expect(state.renewals).toBe(1);
  });

  test('stops every item handled at the same time when the job is no longer this run’s', async () => {
    const { runner, state } = leaseRunner();
    const keepLease = leaseKeeper(runner, job);
    state.clock = JOB_LEASE_MS;
    state.held = false;
    const results = await Promise.allSettled(Array.from({ length: 3 }, keepLease));
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(state.renewals).toBe(1);
  });
});

describe('concurrencyLimit', () => {
  test('runs at most the limit at once, the waiting ones in the order they asked, past a failed task', async () => {
    const limit = concurrencyLimit(2);
    let running = 0;
    let most = 0;
    const started: number[] = [];
    const task = (index: number) =>
      limit(async () => {
        started.push(index);
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        if (index === 1) throw new Error('task 1 failed');
        return index;
      });
    const results = await Promise.allSettled([0, 1, 2, 3, 4].map(task));
    expect(most).toBe(2);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
      'fulfilled',
    ]);
  });
});

describe('isPassingFailure', () => {
  test('takes a stopped Worker, an overloaded D1, no Container, one that did not start and an unknown recipe for passing', () => {
    const overloaded = new Error(
      'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.',
    );
    for (const error of [
      new JobStoppedError(),
      overloaded,
      // As drizzle reports it.
      new Error('Failed query: select 1', { cause: overloaded }),
      new Error('There is no container instance that can be provided to this Durable Object, try again later'),
      containerNotStarted('exited with 1'),
      unknownRecipe('web-webp-0'),
    ]) {
      expect(isPassingFailure(error)).toBe(true);
    }
  });

  test('takes anything else for a failure of the job', () => {
    for (const message of [
      'The uploaded file song/a.wav is missing from staging.',
      'Declare the rights before preparing.',
      'It failed.',
      'Worker exceeded memory limit.',
    ]) {
      expect(isPassingFailure(new Error(message))).toBe(false);
    }
  });
});

describe('jobRetryDelay', () => {
  test('waits longer each time, up to the last delay', () => {
    expect(jobRetryDelay(0)).toBe(60_000);
    expect(jobRetryDelay(1)).toBe(5 * 60_000);
    expect(jobRetryDelay(4)).toBe(60 * 60_000);
    expect(jobRetryDelay(23)).toBe(JOB_RETRY_DELAYS_MS.at(-1));
    expect(jobRetryDelay(-1)).toBe(60_000);
  });
});
