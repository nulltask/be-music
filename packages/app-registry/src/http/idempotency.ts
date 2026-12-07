import { sha256Hex } from '@be-music/shared-utils/hash';
import { and, eq, lte } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import { idempotencyKeys } from '../db/schema.ts';
import { Problem } from './problem.ts';

/** How long a creating request's result is replayed for its key. */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** A reservation not yet answered, so a concurrent retry waits instead of running the operation twice. */
const IN_PROGRESS = 0;

export interface IdempotentResult {
  status: number;
  body: unknown;
}

/**
 * Runs a creating POST once per `Idempotency-Key` (docs/registry-spec.md section 7). The key is bound to the actor,
 * the operation and a digest of the request: a retry with the same request replays the stored answer, the same key with
 * another request is 409. The key is reserved before the operation runs, so concurrent retries cannot both run it; a
 * failed operation releases its key.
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
  await db.delete(idempotencyKeys).where(and(where, lte(idempotencyKeys.expiresAt, now)));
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
    .set({ status: result.status, resultJSON })
    .where(and(where, eq(idempotencyKeys.status, IN_PROGRESS)));
  return replay(result.status, resultJSON);
}

function replay(status: number, resultJSON: string): Response {
  return new Response(resultJSON, {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
