import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { MAX_CHAINED_JOBS, runJobStep } from './dispatch.ts';

/** How long a job whose attempt failed waits before it is run again, the first time. */
const RETRY_DELAY_MS = 10_000;

/** The job to run. */
export interface JobWorkflowParams {
  jobId: string;
}

/**
 * The Workflow that runs one job (docs/registry-spec.md section 5.4): a step outlives the request that queued the
 * job, so a preparation may convert for minutes. The job keeps its own attempts and lease in D1, so the step itself
 * is never retried; a run that stops leaves the job to the Cron sweep, which starts a new instance. A preparation's
 * converted files are stored as it goes, so a new run converts only what is left.
 */
export class JobWorkflow extends WorkflowEntrypoint<Env, JobWorkflowParams> {
  override async run(event: WorkflowEvent<JobWorkflowParams>, step: WorkflowStep): Promise<string> {
    const { payload } = event;
    // A job that queues another (a scan its preparation) hands it to this instance, which runs it as its next step:
    // the preparation then starts when the scan ends and does not wait for an instance of its own to start. So does
    // a job whose attempt failed, which is run again here.
    let jobId = payload.jobId;
    let retries = 0;
    for (let hop = 0; ; hop += 1) {
      const current = jobId;
      const result = await step.do(
        // A step's name is its identity, and a job that is run again has the same ID: the hop tells the runs apart.
        hop === 0 ? 'run the job' : `run the job ${current} (${hop + 1})`,
        { retries: { limit: 0, delay: 0 }, timeout: '30 minutes' },
        () =>
          runJobStep(this.env, current, {
            now: Date.now,
            randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
          }),
      );
      const [next, ...others] = result.queued;
      // Only one follows here; any other gets an instance of its own, as the Cron sweep would give it.
      for (const other of others) await this.env.JOB_WORKFLOW?.create({ params: { jobId: other } });
      if (next === undefined || hop + 1 >= MAX_CHAINED_JOBS) {
        if (next !== undefined) await this.env.JOB_WORKFLOW?.create({ params: { jobId: next } });
        return result.outcome;
      }
      // A failed attempt waits before the next, longer each time: what failed it (no Container to be had in the
      // minutes after a deployment) is seldom over at once, and the job has only `MAX_JOB_ATTEMPTS`.
      if (result.outcome === 'retry') {
        await step.sleep(`wait before run ${hop + 2}`, RETRY_DELAY_MS * 2 ** Math.min(retries, 3));
        retries += 1;
      }
      jobId = next;
    }
  }
}
