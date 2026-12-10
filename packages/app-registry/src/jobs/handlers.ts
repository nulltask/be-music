import { runPrepareJob } from '../prepare/run.ts';
import { publishRegistration } from '../releases/automatic.ts';
import { runScanJob } from '../scan/run.ts';
import { runJob, runQueuedJobs, type JobHandlers, type JobRunner } from './runner.ts';

/** What runs each kind of job. */
export const JOB_HANDLERS: JobHandlers = {
  scan: runScanJob,
  prepare: async (runner, job) => {
    const outcome = await runPrepareJob(runner, job);
    if (outcome === 'succeeded') await publishRegistration(runner, job.draft_id, job.generation, job.id);
    return outcome;
  },
};

/** Claims and runs one job by ID (a scan or a preparation), if it can be claimed now. */
export const runQueuedJob = (runner: JobRunner, jobId: string) => runJob(runner, JOB_HANDLERS, jobId);

/** The scheduled sweep over every kind of job. */
export const runPendingJobs = (runner: JobRunner, limit?: number) => runQueuedJobs(runner, JOB_HANDLERS, limit);
