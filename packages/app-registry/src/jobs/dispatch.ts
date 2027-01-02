import {
  containerConverter,
  containerVideoConverter,
  type Converter,
  type VideoConverter,
} from '../convert/converter.ts';
import type { AppContext } from '../context.ts';
import type { Env } from '../env.ts';
import { publishWaitingRegistrations } from '../releases/automatic.ts';
import { queueWaitingRegistrations } from '../prepare/auto.ts';
import { namespaceRelays, relayedStore } from '../storage/relay.ts';
import { readIntake } from '../operations/intake.ts';
import { runPendingJobs, runQueuedJob } from './handlers.ts';
import { JOBS_PER_RUN, sweepJobs, type JobRunner } from './runner.ts';

/** The clock, randomness and converters a job runs with. */
export interface RunnerDependencies {
  now: () => number;
  randomBytes: (length: number) => Uint8Array;
  converter?: Converter;
  videoConverter?: VideoConverter;
}

/** The given video converter, else the bound Container's, else none. */
function boundVideoConverter(env: Env, deps: Pick<RunnerDependencies, 'videoConverter'>): VideoConverter | undefined {
  return (
    deps.videoConverter ??
    (env.VIDEO_CONVERTER === undefined ? undefined : containerVideoConverter(env.VIDEO_CONVERTER))
  );
}

/** The video converter a request uses, outside a job. */
export function videoConverterOf(c: AppContext): VideoConverter | undefined {
  return boundVideoConverter(c.env, c.get('deps'));
}

/** A job runner over `env`: the given converters, else the bound Containers', else none. */
export function runnerOf(env: Env, deps: RunnerDependencies): JobRunner {
  const converter = deps.converter ?? (env.CONVERTER === undefined ? undefined : containerConverter(env.CONVERTER));
  const videoConverter = boundVideoConverter(env, deps);
  const workflow = env.JOB_WORKFLOW;
  const relay = env.BLOB_RELAY === undefined ? undefined : relayedStore(namespaceRelays(env.BLOB_RELAY));
  const runner: JobRunner = {
    env,
    now: deps.now,
    randomBytes: deps.randomBytes,
    ...(converter === undefined ? {} : { converter }),
    ...(videoConverter === undefined ? {} : { videoConverter }),
    ...(relay === undefined ? {} : { relay }),
    // As `dispatchJob` starts one: a Workflow instance where it is bound, otherwise in this run.
    startJob: (jobId) =>
      workflow === undefined ? runQueuedJob(runner, jobId) : workflow.create({ params: { jobId } }),
  };
  return runner;
}

/**
 * Starts a queued job after the response (docs/registry-spec.md section 5.4): as a Workflow instance where the
 * Workflow is bound, which may run long and outlives the request, otherwise in this Worker's background. Either way
 * the job's claim and lease keep two runs from working on it at once.
 */
export function dispatchJob(c: AppContext, jobId: string): void {
  const deps = c.get('deps');
  const workflow = c.env.JOB_WORKFLOW;
  deps.runInBackground(c, () =>
    workflow === undefined ? runQueuedJob(runnerOf(c.env, deps), jobId) : workflow.create({ params: { jobId } }),
  );
}

/**
 * The Cron sweep: due jobs start as Workflow instances where the Workflow is bound, otherwise run here in turn.
 */
export async function sweepAndDispatch(env: Env, deps: RunnerDependencies): Promise<void> {
  // Paused by an operator: queued jobs wait, running ones finish (section 9.3).
  if ((await readIntake(env.DB)).paused) return;
  const runner = runnerOf(env, deps);
  const workflow = env.JOB_WORKFLOW;
  await publishWaitingRegistrations(runner, JOBS_PER_RUN);
  await queueWaitingRegistrations(runner, JOBS_PER_RUN);
  if (workflow === undefined) {
    await runPendingJobs(runner);
    return;
  }
  for (const jobId of await sweepJobs(runner, JOBS_PER_RUN)) await workflow.create({ params: { jobId } });
}

/** Jobs one Workflow instance runs in a row before the next one gets an instance of its own. */
export const MAX_CHAINED_JOBS = 4;

/**
 * Runs one queued job as a Workflow step: the job's outcome, and the jobs it queued, which it does not start itself
 * so the instance can run them next. A job whose attempt failed and has attempts left is the first of them.
 */
export async function runJobStep(
  env: Env,
  jobId: string,
  deps: RunnerDependencies,
): Promise<{ outcome: string; queued: string[] }> {
  const queued: string[] = [];
  const runner = {
    ...runnerOf(env, deps),
    startJob: async (id: string) => {
      queued.push(id);
    },
  };
  const outcome = String(await runQueuedJob(runner, jobId));
  // An attempt that failed left the job queued: the instance runs it again as its next step, ahead of anything it
  // queued, so the job does not wait for the Cron sweep to find it.
  if (outcome === 'retry') queued.unshift(jobId);
  return { outcome, queued };
}
