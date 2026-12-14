import { createApp } from './app.ts';
import { abortExpiredUploads, discardStaleStaging } from './drafts/expiry.ts';
import type { Env } from './env.ts';
import { sweepCatalogMetadata } from './catalogs/metadata-backfill.ts';
import { processOutbox } from './catalogs/outbox.ts';
import { collectGarbage } from './gc/collect.ts';
import { purgeExpiredIdempotencyKeys } from './http/idempotency.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';
import { sweepOriginalArchives } from './releases/archive-backfill.ts';
import { sweepTrackChartsets } from './scoreboard/chartsets.ts';

export type { AppType } from './app.ts';
export { ConverterContainer } from './convert/container.ts';
export { VideoConverterContainer } from './convert/video-container.ts';
export { JobWorkflow } from './jobs/workflow.ts';
export { BlobRelayObject } from './storage/relay-object.ts';
export { RegistryLibrary } from './library/entrypoint.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  /**
   * The Cron Trigger (`cloudflare.config.ts`): jobs that are queued or whose run stopped mid-job, outbox events not
   * delivered yet, and backfills for original archives and chart metadata. Hourly cleanup collects garbage and
   * removes expired uploads, unused staging files and expired idempotency keys, and the Scoreboard is asked which work
   * the tracks asked about longest ago belong to (ADR 0055).
   */
  async scheduled(controller, env, context) {
    context.waitUntil(
      sweepAndDispatch(env, { now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
    context.waitUntil(processOutbox({ env, now: Date.now }));
    context.waitUntil(sweepOriginalArchives(env, Date.now()));
    context.waitUntil(sweepCatalogMetadata(env, Date.now()));
    // Once an hour is enough for objects kept an hour or more.
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) {
      context.waitUntil(collectGarbage({ env, now: Date.now }));
      context.waitUntil(abortExpiredUploads(env, Date.now()));
      context.waitUntil(discardStaleStaging(env, Date.now()));
      context.waitUntil(purgeExpiredIdempotencyKeys(env.DB, Date.now()));
      context.waitUntil(sweepTrackChartsets(env, Date.now()));
    }
  },
} satisfies ExportedHandler<Env>;
