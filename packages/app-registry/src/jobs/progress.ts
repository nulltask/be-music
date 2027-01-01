import type { ClaimedJob, JobRunner } from './runner.ts';

/**
 * The stages a job reports while it runs, in the order it shows them. A scan reads the files and analyzes them; a
 * preparation stores them, converts what the web profiles deliver, bundles the small ones, packs the originals into a
 * ZIP, exports for Bemuse and waits for the videos, the SoundFonts and the preview, which are made beside all of that.
 * A use allowed after publication needs only the ZIPs or the Bemuse export. A stage with nothing to do is skipped.
 */
export const JOB_STAGES = {
  scan: ['read', 'analyze'],
  prepare: ['store', 'convert', 'bundle', 'archive', 'bemuse', 'video', 'soundfont', 'preview', 'manifest'],
  permissions: ['archive', 'bemuse'],
} as const;

export type JobStage = (typeof JOB_STAGES)[keyof typeof JOB_STAGES][number];

/** Where a running job is: `done` of the stage's `total` items (files, conversions, bundles or chunks). */
export interface JobProgress {
  stage: JobStage;
  done: number;
  total: number;
}

/** Reports the job's stage and how far it is; resolves once the report is written, or at once when it is skipped. */
export type ProgressReporter = (stage: JobStage, done: number, total: number) => Promise<void>;

/** A reporter for callers that have none: a job step run on its own, as in a test. */
export const noProgress: ProgressReporter = async () => undefined;

/**
 * A reporter for the stages in `order` that run at once: only the first of them that has not finished is written, so
 * the job shows one stage after another instead of jumping between them. `finish` says a stage ended, or had nothing
 * to do. A stage outside `order` is written as it is reported.
 */
export function sequencedProgress(
  progress: ProgressReporter,
  order: readonly JobStage[],
): { report: ProgressReporter; finish(stage: JobStage): void } {
  const finished = new Set<JobStage>();
  return {
    report: (stage, done, total) => {
      const showing = order.find((candidate) => !finished.has(candidate));
      return order.includes(stage) && stage !== showing ? Promise.resolve() : progress(stage, done, total);
    },
    finish: (stage) => {
      finished.add(stage);
    },
  };
}

/** A stage's reports are written at most this often, so a job of thousands of files writes a handful of rows. */
export const PROGRESS_WRITE_MS = 2000;

const ALL_STAGES = new Set<string>([...JOB_STAGES.scan, ...JOB_STAGES.prepare]);

/**
 * The progress a running job last reported, from its `progress_json`; undefined for anything else the column holds
 * (a finished job's summary, a failed attempt's error, nothing yet).
 */
export function jobProgressOf(progress: unknown): JobProgress | undefined {
  if (typeof progress !== 'object' || progress === null) return undefined;
  const { stage, done, total } = progress as Record<string, unknown>;
  if (typeof stage !== 'string' || !ALL_STAGES.has(stage)) return undefined;
  if (typeof done !== 'number' || typeof total !== 'number') return undefined;
  if (!Number.isFinite(done) || !Number.isFinite(total) || total < 0) return undefined;
  return { stage: stage as JobStage, done: Math.min(Math.max(done, 0), total), total };
}

/**
 * A job's progress reporter: writes the stage and its counts to the job's row, which the draft page and
 * `GET /v0/jobs/:id` show. A new stage is written at once, later reports of the same stage every
 * `PROGRESS_WRITE_MS`. Only the attempt that still runs the job writes, so a cancelled or reclaimed run leaves the
 * row alone; a write that fails is dropped, since the job's work does not depend on it.
 */
export function progressReporter(runner: JobRunner, job: ClaimedJob): ProgressReporter {
  let stageWritten: JobStage | undefined;
  let written = 0;
  return async (stage, done, total) => {
    const now = runner.now();
    if (stage === stageWritten && now - written < PROGRESS_WRITE_MS) return;
    stageWritten = stage;
    written = now;
    const progress: JobProgress = { stage, done, total };
    await runner.env.DB.prepare(
      `update jobs set progress_json = ?2 where id = ?1 and state = 'running' and attempts = ?3`,
    )
      .bind(job.id, JSON.stringify(progress), job.attempts)
      .run()
      .catch(() => undefined);
  };
}
