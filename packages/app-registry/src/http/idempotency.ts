import { sha256Hex } from '@be-music/shared-utils/hash';
import { and, eq, lte, or } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import { idempotencyKeys } from '../db/schema.ts';
import { Problem } from './problem.ts';

/** How long a creating request's result is replayed for its key. */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** A reservation not yet answered, so a concurrent retry waits instead of running the operation twice. */
const IN_PROGRESS = 0;

/**
 * How long a reservation holds its key. An invocation that ended without answering (a dropped connection, a limit)
 * leaves its reservation behind; past this, a retry takes the key over instead of being refused for a day.
 */
export const IDEMPOTENCY_RESERVATION_MS = 5 * 60 * 1000;

export interface IdempotentResult {
  status: number;
  body: unknown;
  /**
   * What a retry is answered with, when the first answer must not be stored: a body that carries a secret shown once
   * (an invitation token) is replayed without it.
   */
  replayBody?: unknown;
}

/**
 * Runs a creating POST once per `Idempotency-Key` (docs/registry-spec.md section 7). The key is bound to the actor,
 * the operation and a digest of the request: a retry with the same request replays the stored answer, the same key with
 * another request is 409. The key is reserved before the operation runs, so concurrent retries cannot both run it; a
 * failed operation releases its key, and a reservation left unanswered lapses after `IDEMPOTENCY_RESERVATION_MS`.
 */
export async function runIdempotent(
  c: AppContext,
  actor: Actor,
  operation: string,
  request: unknown,
  run: () => Promise<IdempotentResult>,
): Promise<Response> {
  const key = c.req.header('idempotency-key');
  if (key === undefined || !KEY_PATTERN.test(key)) {
    throw new Problem(
      400,
      'idempotency-key-required',
      'Send an Idempotency-Key header of 1 to 255 visible characters.',
    );
  }
  const db = c.get('db');
  const now = c.get('deps').now();
  const requestDigest = sha256Hex(JSON.stringify([c.req.method, c.req.path, request]));
  const where = and(
    eq(idempotencyKeys.actorSub, actor.sub),
    eq(idempotencyKeys.operation, operation),
    eq(idempotencyKeys.key, key),
  );
  // An expired answer, or a reservation its invocation abandoned (reserved at `expiresAt - IDEMPOTENCY_TTL_MS`).
  await db
    .delete(idempotencyKeys)
    .where(
      and(
        where,
        or(
          lte(idempotencyKeys.expiresAt, now),
          and(
            eq(idempotencyKeys.status, IN_PROGRESS),
            lte(idempotencyKeys.expiresAt, now + IDEMPOTENCY_TTL_MS - IDEMPOTENCY_RESERVATION_MS),
          ),
        ),
      ),
    );
  const reserved = await db
    .insert(idempotencyKeys)
    .values({
      actorSub: actor.sub,
      operation,
      key,
      requestDigest,
      status: IN_PROGRESS,
      resultJSON: '',
      expiresAt: now + IDEMPOTENCY_TTL_MS,
    })
    .onConflictDoNothing()
    .run();
  if (reserved.meta.changes === 0) {
    const stored = await db.query.idempotencyKeys.findFirst({ where });
    if (stored === undefined) {
      throw new Problem(409, 'request-in-progress', 'The request with this Idempotency-Key is still running.');
    }
    if (stored.requestDigest !== requestDigest) {
      throw new Problem(409, 'idempotency-key-reused', 'This Idempotency-Key was used for another request.');
    }
    if (stored.status === IN_PROGRESS) {
      throw new Problem(409, 'request-in-progress', 'The request with this Idempotency-Key is still running.');
    }
    return replay(stored.status, stored.resultJSON);
  }
  let result: IdempotentResult;
  try {
    result = await run();
  } catch (error) {
    await db.delete(idempotencyKeys).where(and(where, eq(idempotencyKeys.status, IN_PROGRESS)));
    throw error;
  }
  const resultJSON = JSON.stringify(result.body);
  await db
    .update(idempotencyKeys)
    .set({
      status: result.status,
      resultJSON: result.replayBody === undefined ? resultJSON : JSON.stringify(result.replayBody),
    })
    .where(and(where, eq(idempotencyKeys.status, IN_PROGRESS), eq(idempotencyKeys.requestDigest, requestDigest)));
  return replay(result.status, resultJSON);
}

/**
 * Deletes the keys past their expiry, for the Cron: a key is otherwise removed only when it is sent again, so the
 * table would keep every answer ever given. Returns how many were deleted.
 */
export async function purgeExpiredIdempotencyKeys(db: D1Database, now: number): Promise<number> {
  const purged = await db.prepare('delete from idempotency_keys where expires_at <= ?').bind(now).run();
  return purged.meta.changes;
}

function replay(status: number, resultJSON: string): Response {
  return new Response(resultJSON, {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
