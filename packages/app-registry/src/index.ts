import { createApp } from './app.ts';
import { abortExpiredUploads } from './drafts/expiry.ts';
import type { Env } from './env.ts';
import { processOutbox } from './catalogs/outbox.ts';
import { collectGarbage } from './gc/collect.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';

export type { AppType } from './app.ts';
export { ConverterContainer } from './convert/container.ts';
export { JobWorkflow } from './jobs/workflow.ts';
export { RegistryLibrary } from './library/entrypoint.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  /**
   * The Cron Trigger (`cloudflare.config.ts`): jobs that are queued or whose run stopped mid-job, outbox events not
   * delivered yet, and the garbage collection.
   */
  async scheduled(controller, env, context) {
    context.waitUntil(
      sweepAndDispatch(env, { now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
    context.waitUntil(processOutbox({ env, now: Date.now }));
    // Once an hour is enough for objects kept an hour or more.
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) {
      context.waitUntil(collectGarbage({ env, now: Date.now }));
      context.waitUntil(abortExpiredUploads(env, Date.now()));
    }
  },
} satisfies ExportedHandler<Env>;
