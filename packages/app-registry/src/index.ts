import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { runPendingJobs } from './jobs/handlers.ts';

export type { AppType } from './app.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  /** The Cron Trigger (`cloudflare.config.ts`): jobs that are queued or whose Worker stopped mid-job. */
  async scheduled(_controller, env, context) {
    context.waitUntil(
      runPendingJobs({ env, now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
  },
} satisfies ExportedHandler<Env>;
