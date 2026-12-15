import {
  advanceCatalogs,
  catalogsOfPackage,
  catalogsOfRelease,
  currentCatalog,
  type CatalogContext,
  type CatalogTarget,
} from './build.ts';

/** Events handled per run, so a run stays well inside a Worker's limits; the rest wait for the next. */
export const OUTBOX_BATCH = 25;
/** After this many failed attempts an event is set aside as failed, for an operator to look at. */
export const MAX_OUTBOX_ATTEMPTS = 8;
/** How long a claimed event stays out of other runs' reach. */
const CLAIM_MS = 5 * 60 * 1000;

/** Publication and permission changes that alter what catalogs list (docs/registry-spec.md section 8). */
const RELEASE_EVENTS = new Set([
  'release.published',
  'release.yanked',
  'release.held',
  'release.restored',
  'release.grants-changed',
  'release.visibility-changed',
]);
const PACKAGE_EVENTS = new Set(['package.published', 'package.yanked', 'package.visibility-changed']);

/** The wait before retrying an event: 30 seconds, doubling each attempt. */
export const outboxBackoffMs = (attempts: number) => 30_000 * 2 ** Math.max(0, attempts - 1);

/**
 * Delivers pending outbox events (docs/registry-spec.md section 8): a change to a Release advances the generation of
 * every catalog it is in and builds the new snapshots, so a takedown leaves the catalogs at once rather than at the
 * next periodic rebuild. Each event is claimed before it is handled, so two runs never handle it at the same time;
 * one that fails is retried later with a growing wait. Returns how many events were done.
 */
export async function processOutbox(ctx: CatalogContext): Promise<number> {
  const { DB } = ctx.env;
  const now = ctx.now();
  const due = await DB.prepare(
    `select id, event_type, payload_json, attempts from outbox where status = 'pending' and next_attempt_at <= ?
     order by created_at, id limit ${OUTBOX_BATCH}`,
  )
    .bind(now)
    .all<{ id: string; event_type: string; payload_json: string; attempts: number }>();
  let done = 0;
  for (const event of due.results) {
    const claimed = await DB.prepare(
      `update outbox set attempts = attempts + 1, next_attempt_at = ?3
       where id = ?1 and status = 'pending' and attempts = ?2`,
    )
      .bind(event.id, event.attempts, now + CLAIM_MS)
      .run();
    if (claimed.meta.changes === 0) continue;
    const attempts = event.attempts + 1;
    try {
      await handleEvent(ctx, event.event_type, JSON.parse(event.payload_json) as Record<string, unknown>);
      await DB.prepare(`update outbox set status = 'done' where id = ?`).bind(event.id).run();
      done += 1;
    } catch (error) {
      console.error(`outbox ${event.event_type} ${event.id}`, error);
      const failed = attempts >= MAX_OUTBOX_ATTEMPTS;
      await DB.prepare(`update outbox set status = ?2, next_attempt_at = ?3 where id = ?1`)
        .bind(event.id, failed ? 'failed' : 'pending', ctx.now() + outboxBackoffMs(attempts))
        .run();
    }
  }
  return done;
}

async function handleEvent(ctx: CatalogContext, type: string, payload: Record<string, unknown>): Promise<void> {
  if (PACKAGE_EVENTS.has(type) && typeof payload.packageId === 'string') {
    await refreshCatalogs(ctx, catalogsOfPackage(payload.packageId));
    return;
  }
  if (typeof payload.releaseId !== 'string') return;
  if (type === 'release.catalog-metadata-refreshed') {
    await refreshCatalogs(
      ctx,
      (await catalogsOfRelease(ctx, payload.releaseId)).filter(({ kind }) => !kind.startsWith('bemuse')),
    );
    return;
  }
  if (!RELEASE_EVENTS.has(type)) return;
  const targets = await catalogsOfRelease(ctx, payload.releaseId);
  await refreshCatalogs(ctx, targets);
}

/** Advances each catalog and builds its new snapshot now, so readers never wait on a build. */
export async function refreshCatalogs(ctx: CatalogContext, targets: readonly CatalogTarget[]): Promise<void> {
  await advanceCatalogs(ctx, targets);
  for (const target of targets) await currentCatalog(ctx, target);
}
