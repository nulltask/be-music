import { deliverPushes, pruneNotifications } from '@be-music/service-notifications';
import { createApp } from './app.ts';
import { bmsSearchLookup, refreshStaleChartsets } from './chartsets/refresh.ts';
import { openDatabase } from './db/client.ts';
import { NOTIFICATIONS_CRON } from './crons.ts';
import type { Env } from './env.ts';
import { describeNotification } from './notifications.ts';
import { registryOrigin } from './registry.ts';
import { confirmByRegistry } from './scores/chart-files.ts';
import { refreshStaleDifficultyTable } from './tables/refresh.ts';
import { followedRegistryTables, pruneRegistryTables, registryAwareFetch } from './tables/registry-sources.ts';
import { DIFFICULTY_TABLE_SOURCES } from './tables/sources.ts';

export type { AppType } from './app.ts';
export { ScoreboardCharts } from './charts-entrypoint.ts';

const app = createApp({
  // The typefaces and the renderer are large, so only a request for a picture loads them.
  drawLinkCard: async (card, pictures) =>
    (await import('@be-music/service-link-preview/worker')).drawLinkCard(card, pictures),
});

/** Reads one stale difficulty table: the fixed list's, or the Registry's, which drops the tables it took down. */
async function refreshTables(env: Env, db: ReturnType<typeof openDatabase>): Promise<void> {
  const origin = registryOrigin(env, env.PUBLIC_ORIGIN ?? 'https://scoreboard.be-music.app');
  const registry = await followedRegistryTables(env, origin);
  if (registry !== undefined)
    await pruneRegistryTables(
      env.DB,
      registry.map((source) => source.id),
    );
  await refreshStaleDifficultyTable(db, registryAwareFetch(env, origin, fetch.bind(globalThis)), Date.now(), [
    ...DIFFICULTY_TABLE_SOURCES,
    ...(registry ?? []),
  ]);
}

export default {
  fetch: app.fetch,
  /**
   * The Cron Triggers (src/crons.ts). Every five minutes one pushes the notifications. Every hour the other files charts under their chartsets and re-checks old answers, reads
   * one difficulty table again when its
   * entries are a day old: one of the fixed list, or one Be-Music Registry publishes, and asks the Registry which charts
   * the files players claim are (ADR 0055); it also deletes old notifications.
   */
  async scheduled(controller, env, context) {
    if (controller.cron === NOTIFICATIONS_CRON) {
      context.waitUntil(
        deliverPushes({
          DB: env.DB,
          vapidKey: env.VAPID_KEY,
          origin: env.PUBLIC_ORIGIN ?? 'https://scoreboard.be-music.app',
          describe: describeNotification,
          now: Date.now,
        }),
      );
      return;
    }
    const db = openDatabase(env.DB);
    context.waitUntil(
      Promise.all([
        refreshStaleChartsets(db, bmsSearchLookup(), Date.now()),
        refreshTables(env, db),
        confirmByRegistry(db, env, Date.now()),
        pruneNotifications(env.DB, Date.now()),
      ]),
    );
  },
} satisfies ExportedHandler<Env>;
