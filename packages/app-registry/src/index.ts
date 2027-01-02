import { deliverPushes, pruneNotifications } from '@be-music/service-notifications';
import { createApp } from './app.ts';
import { abortExpiredUploads, discardStaleStaging } from './drafts/expiry.ts';
import type { Env } from './env.ts';
import { describeNotification } from './notifications/describe.ts';
import { processOutbox } from './catalogs/outbox.ts';
import { refreshRegistryCounts } from './browse/counts.ts';
import { refreshStatistics } from './db/statistics.ts';
import { collectGarbage } from './gc/collect.ts';
import { purgeExpiredIdempotencyKeys } from './http/idempotency.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';
import { sweepTrackChartsets } from './scoreboard/chartsets.ts';

export type { AppType } from './app.ts';
export { ConverterContainer } from './convert/container.ts';
export { VideoConverterContainer } from './convert/video-container.ts';
export { ConverterObject } from './convert/converter-object.ts';
export { VideoConverterObject } from './convert/video-converter-object.ts';
export { JobWorkflow } from './jobs/workflow.ts';
export { BlobRelayObject } from './storage/relay-object.ts';
export { RegistryLibrary } from './library/entrypoint.ts';

const app = createApp({
  // The module brings the typefaces and the renderer, which only a request for a picture needs.
  drawLinkCard: async (card) => (await import('@be-music/service-link-preview/worker')).drawLinkCard(card),
});

export default {
  fetch: app.fetch,
  /**
   * The Cron Trigger (`cloudflare.config.ts`): jobs that are queued or whose run stopped mid-job, and outbox events
   * not delivered yet. Hourly cleanup collects garbage and removes expired uploads, unused staging files and expired idempotency keys, and the Scoreboard is asked which work
   * the tracks asked about longest ago belong to (ADR 0055). Notifications are pushed every minute and kept 90 days.
   * The query planner's statistics follow the tables as they grow, and the front page's counts stay under an hour old unread.
   */
  async scheduled(controller, env, context) {
    context.waitUntil(
      sweepAndDispatch(env, { now: Date.now, randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)) }),
    );
    context.waitUntil(processOutbox({ env, now: Date.now }));
    context.waitUntil(
      deliverPushes({
        DB: env.DB,
        vapidKey: env.VAPID_KEY,
        origin: env.PUBLIC_ORIGIN ?? 'https://registry.be-music.app',
        describe: describeNotification,
        now: Date.now,
      }),
    );
    // Once an hour is enough for objects kept an hour or more.
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) {
      context.waitUntil(collectGarbage({ env, now: Date.now }));
      context.waitUntil(abortExpiredUploads(env, Date.now()));
      context.waitUntil(discardStaleStaging(env, Date.now()));
      context.waitUntil(purgeExpiredIdempotencyKeys(env.DB, Date.now()));
      context.waitUntil(sweepTrackChartsets(env, Date.now()));
      context.waitUntil(pruneNotifications(env.DB, Date.now()));
      context.waitUntil(refreshStatistics(env.DB));
      context.waitUntil(refreshRegistryCounts(env.DB, Date.now()));
    }
  },
} satisfies ExportedHandler<Env>;
