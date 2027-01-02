import { loggableError } from '@be-music/service-auth-client/error-log';
import {
  advanceCatalogs,
  catalogsNamingPublisher,
  catalogsNamingTrack,
  catalogsOfPackage,
  catalogsOfRelease,
  catalogsOfTransferredTrack,
  currentCatalog,
  type CatalogContext,
  type CatalogTarget,
} from './build.ts';
import { isOutboxEvent, OUTBOX_EVENTS } from './events.ts';
import type { Row } from '../db/rows.ts';

/** Events handled per run, so a run stays well inside a Worker's limits; the rest wait for the next. */
export const OUTBOX_BATCH = 25;
/** After this many failed attempts an event is set aside as failed, for an operator to look at. */
export const MAX_OUTBOX_ATTEMPTS = 8;
/**
 * Catalogs built at once for an event; the next read of each of the others builds it. A renamed Publisher may be named
 * in hundreds, and a run has only so many requests to D1 and R2.
 */
export const CATALOG_BUILDS = 25;
/** How long a claimed event stays out of other runs' reach. */
const CLAIM_MS = 5 * 60 * 1000;

/** The wait before retrying an event: 30 seconds, doubling each attempt. */
export const outboxBackoffMs = (attempts: number) => 30_000 * 2 ** Math.max(0, attempts - 1);

/**
 * Delivers pending outbox events (docs/registry-spec.md section 8): a change to a Release, say, advances the generation
 * of every catalog it is in and builds the new snapshots, so a takedown leaves the catalogs at once rather than at the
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
    .all<Row<'outbox', 'id' | 'event_type' | 'payload_json' | 'attempts'>>();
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
      console.error(`outbox ${event.event_type} ${event.id}`, loggableError(error));
      const failed = attempts >= MAX_OUTBOX_ATTEMPTS;
      await DB.prepare(`update outbox set status = ?2, next_attempt_at = ?3 where id = ?1`)
        .bind(event.id, failed ? 'failed' : 'pending', ctx.now() + outboxBackoffMs(attempts))
        .run();
    }
  }
  return done;
}

async function handleEvent(ctx: CatalogContext, type: string, payload: Record<string, unknown>): Promise<void> {
  await refreshCatalogs(ctx, await catalogsOfEvent(ctx, type, payload));
}

/** The catalogs an event has built again. One this version does not know fails, so it is retried and then set aside. */
async function catalogsOfEvent(
  ctx: CatalogContext,
  type: string,
  { releaseId, packageId, publisherId, trackId, fromPublisherId, toPublisherId }: Record<string, unknown>,
): Promise<CatalogTarget[]> {
  if (!isOutboxEvent(type)) throw new Error('unknown event');
  const scope = OUTBOX_EVENTS[type];
  if (scope === 'package') {
    if (typeof packageId !== 'string') throw new Error('the event names no Package');
    return catalogsOfPackage(packageId);
  }
  if (scope === 'publisher') {
    if (typeof publisherId !== 'string') throw new Error('the event names no Publisher');
    return catalogsNamingPublisher(ctx, publisherId);
  }
  if (scope === 'track') {
    if (typeof trackId !== 'string') throw new Error('the event names no Track');
    return catalogsNamingTrack(ctx, trackId);
  }
  if (scope === 'track-transfer') {
    if (typeof trackId !== 'string' || typeof fromPublisherId !== 'string' || typeof toPublisherId !== 'string')
      throw new Error('the event names no transfer');
    return catalogsOfTransferredTrack(ctx, trackId, [fromPublisherId, toPublisherId]);
  }
  if (typeof releaseId !== 'string') throw new Error('the event names no Release');
  const targets = await catalogsOfRelease(ctx, releaseId);
  return scope === 'native-release' ? targets.filter(({ kind }) => !kind.startsWith('bemuse')) : targets;
}

/**
 * Advances each catalog, so none serves what it said before, and builds the new snapshots of the first
 * {@link CATALOG_BUILDS} now, so their readers do not wait on a build.
 */
export async function refreshCatalogs(ctx: CatalogContext, targets: readonly CatalogTarget[]): Promise<void> {
  await advanceCatalogs(ctx, targets);
  for (const target of targets.slice(0, CATALOG_BUILDS)) await currentCatalog(ctx, target);
}
