import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';

export type { AppType } from './app.ts';
export { ConverterContainer } from './convert/container.ts';
export { JobWorkflow } from './jobs/workflow.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  /** The Cron Trigger (`cloudflare.config.ts`): jobs that are queued or whose run stopped mid-job. */
  async scheduled(_controller, env, context) {
    context.waitUntil(
      sweepAndDispatch(env, { now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
  },
} satisfies ExportedHandler<Env>;
