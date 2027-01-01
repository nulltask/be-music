import { fillPrepareSlots } from '../prepare/auto.ts';
import { runPrepareJob } from '../prepare/run.ts';
import { publishRegistration } from '../releases/automatic.ts';
import { runPermissionsJob } from '../releases/permissions-job.ts';
import { runScanJob } from '../scan/run.ts';
import { runJob, runQueuedJobs, type JobHandlers, type JobRunner } from './runner.ts';

/** What runs each kind of job. */
export const JOB_HANDLERS: JobHandlers = {
  scan: runScanJob,
  prepare: async (runner, job) => {
    const outcome = await runPrepareJob(runner, job);
    // The preparation stored every object of its manifest in this run, so the publication does not ask for them again.
    if (outcome === 'succeeded') await publishRegistration(runner, job.draft_id, job.generation, job.id, job.id);
    // A retried attempt still holds its slot; any other end frees it for a registration waiting for one.
    if (outcome !== 'retry') await fillPrepareSlots(runner);
    return outcome;
  },
  permissions: runPermissionsJob,
};

/** Claims and runs one job by ID (a scan or a preparation), if it can be claimed now. */
export const runQueuedJob = (runner: JobRunner, jobId: string) => runJob(runner, JOB_HANDLERS, jobId);

/** The scheduled sweep over every kind of job. */
export const runPendingJobs = (runner: JobRunner, limit?: number) => runQueuedJobs(runner, JOB_HANDLERS, limit);
