import { describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { JOB_LEASE_MS, leaseKeeper, type ClaimedJob, type JobRunner } from './runner.ts';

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
