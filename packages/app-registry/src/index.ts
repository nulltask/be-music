import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { runQueuedScans } from './scan/run.ts';

export type { AppType } from './app.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  /** The Cron Trigger (`cloudflare.config.ts`): scans that are queued or whose Worker stopped mid-scan. */
  async scheduled(_controller, env, context) {
    context.waitUntil(
      runQueuedScans({ env, now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
  },
} satisfies ExportedHandler<Env>;
