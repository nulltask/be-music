import { runPrepareJob } from '../prepare/run.ts';
import { runScanJob } from '../scan/run.ts';
import { runJob, runQueuedJobs, type JobHandlers, type JobRunner } from './runner.ts';

/** What runs each kind of job. */
export const JOB_HANDLERS: JobHandlers = { scan: runScanJob, prepare: runPrepareJob };

/** Claims and runs one job by ID (a scan or a preparation), if it can be claimed now. */
export const runQueuedJob = (runner: JobRunner, jobId: string) => runJob(runner, JOB_HANDLERS, jobId);

/** The scheduled sweep over every kind of job. */
export const runPendingJobs = (runner: JobRunner, limit?: number) => runQueuedJobs(runner, JOB_HANDLERS, limit);
