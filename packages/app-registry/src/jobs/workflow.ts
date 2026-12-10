import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { backfillCatalogMetadata } from '../catalogs/metadata-backfill.ts';
import type { Env } from '../env.ts';
import { attachOriginalArchive } from '../releases/archive-backfill.ts';
import { runnerOf } from './dispatch.ts';
import { runQueuedJob } from './handlers.ts';

/** A job to run, or a published Release whose archive or chart metadata needs updating. */
export type JobWorkflowParams =
  | { jobId: string }
  | { originalArchiveOf: string }
  | { metadataOf: string; lease: number };

/**
 * The Workflow that runs one job (docs/registry-spec.md section 5.4): a step outlives the request that queued the
 * job, so a preparation may convert for minutes. The job keeps its own attempts and lease in D1, so the step itself
 * is never retried; a run that stops leaves the job to the Cron sweep, which starts a new instance. A preparation's
 * converted files are stored as it goes, so a new run converts only what is left.
 */
export class JobWorkflow extends WorkflowEntrypoint<Env, JobWorkflowParams> {
  override async run(event: WorkflowEvent<JobWorkflowParams>, step: WorkflowStep): Promise<string> {
    const { payload } = event;
    if ('originalArchiveOf' in payload) {
      // The backfill of a published Release's original archive (src/releases/archive-backfill.ts).
      return step.do('attach the original archive', { retries: { limit: 0, delay: 0 }, timeout: '30 minutes' }, () =>
        attachOriginalArchive(this.env, payload.originalArchiveOf, Date.now()),
      );
    }
    if ('metadataOf' in payload) {
      return step.do('backfill chart metadata', { retries: { limit: 0, delay: 0 }, timeout: '30 minutes' }, () =>
        backfillCatalogMetadata(this.env, payload.metadataOf, payload.lease, Date.now()),
      );
    }
    return step.do('run the job', { retries: { limit: 0, delay: 0 }, timeout: '30 minutes' }, async () => {
      const runner = runnerOf(this.env, {
        now: Date.now,
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
      });
      return String(await runQueuedJob(runner, payload.jobId));
    });
  }
}
