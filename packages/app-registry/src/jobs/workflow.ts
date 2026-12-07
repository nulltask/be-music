import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { runnerOf } from './dispatch.ts';
import { runQueuedJob } from './handlers.ts';

/**
 * The Workflow that runs one job (docs/registry-spec.md section 5.4): a step outlives the request that queued the
 * job, so a preparation may convert for minutes. The job keeps its own attempts and lease in D1, so the step itself
 * is never retried; a run that stops leaves the job to the Cron sweep, which starts a new instance. A preparation's
 * converted files are stored as it goes, so a new run converts only what is left.
 */
export class JobWorkflow extends WorkflowEntrypoint<Env, { jobId: string }> {
  override async run(event: WorkflowEvent<{ jobId: string }>, step: WorkflowStep): Promise<string> {
    return step.do('run the job', { retries: { limit: 0, delay: 0 }, timeout: '30 minutes' }, async () => {
      const runner = runnerOf(this.env, {
        now: Date.now,
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
      });
      return String(await runQueuedJob(runner, event.payload.jobId));
    });
  }
}
