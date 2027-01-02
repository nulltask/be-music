import * as v from 'valibot';
import { auditRecord, auditStatement } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange } from '../db/change.ts';
import type { Cell } from '../db/rows.ts';
import { draftQuotas } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';

/**
 * How many drafts one Account may start in {@link DRAFT_QUOTA_WINDOW_MS} unless a moderator gave it a limit of its own
 * (docs/registry-operations.md section 5).
 */
export const DRAFT_QUOTA = 100;
export const DRAFT_QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The largest limit of an Account's own; one that needs more has none (`null`). */
export const MAX_DRAFT_QUOTA = 100_000;

/** An Account's own limit: a number of drafts a day, or `null` for no limit. */
export const draftQuotaSchema = v.strictObject({
  limit: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_DRAFT_QUOTA))),
});
export type DraftQuota = v.InferOutput<typeof draftQuotaSchema>;

/** An Account with a limit of its own, as moderators see it. */
export interface DraftQuotaView extends DraftQuota {
  accountSub: string;
  /** The Account's Artist; null once it has none. */
  artist: { slug: string; displayName: string } | null;
  /** The drafts it started in the last day. */
  started: number;
  updatedAt: string;
  updatedBySub: string;
}

// The action is part of the text: SQLite uses the partial index for a constant only.
const startedBy = (account: string, since: string) =>
  `(select count(*) from audit_events where actor_sub = ${account} and action = 'draft.create' and created_at > ${since})`;

/**
 * Throws 429 `draft-quota` when the Account started as many drafts in the last day as it may. The audit trail keeps
 * every start, so a deleted draft counts as one that is still open does, until a day after it was started.
 */
export async function assertDraftQuota(c: AppContext, actor: Actor, now: number): Promise<void> {
  const row = await c.env.DB.prepare(
    `select ${startedBy('?1', '?2')} as started,
       exists (select 1 from draft_quotas where account_sub = ?1) as own,
       (select daily_limit from draft_quotas where account_sub = ?1) as daily_limit`,
  )
    .bind(actor.sub, now - DRAFT_QUOTA_WINDOW_MS)
    .first<{ started: number; own: number; daily_limit: Cell<'draft_quotas', 'daily_limit'> }>();
  const limit = row?.own ? row.daily_limit : DRAFT_QUOTA;
  if (limit !== null && (row?.started ?? 0) >= limit) {
    throw new Problem(429, 'draft-quota', `This Account can start ${limit} drafts a day; try again later.`);
  }
}

/** Every Account with a limit of its own, the last changed first. */
export async function listDraftQuotas(c: AppContext): Promise<DraftQuotaView[]> {
  const { results } = await c.env.DB.prepare(
    `select q.account_sub, q.daily_limit, q.updated_at, q.updated_by_sub, p.slug, p.display_name,
       ${startedBy('q.account_sub', '?1')} as started
     from draft_quotas q
     left join artists a on a.account_sub = q.account_sub
     left join publishers p on p.id = a.publisher_id
     order by q.updated_at desc, q.account_sub`,
  )
    .bind(c.get('deps').now() - DRAFT_QUOTA_WINDOW_MS)
    .all<{
      account_sub: Cell<'draft_quotas', 'account_sub'>;
      daily_limit: Cell<'draft_quotas', 'daily_limit'>;
      updated_at: Cell<'draft_quotas', 'updated_at'>;
      updated_by_sub: Cell<'draft_quotas', 'updated_by_sub'>;
      slug: Cell<'publishers', 'slug'> | null;
      display_name: Cell<'publishers', 'display_name'> | null;
      started: number;
    }>();
  return results.map((row) => ({
    accountSub: row.account_sub,
    artist: row.slug === null ? null : { slug: row.slug, displayName: row.display_name ?? row.slug },
    limit: row.daily_limit,
    started: row.started,
    updatedAt: new Date(row.updated_at).toISOString(),
    updatedBySub: row.updated_by_sub,
  }));
}

/** The Account behind an Artist's username, which moderators know it by. */
export async function accountOfArtist(c: AppContext, slug: string): Promise<string | null> {
  return c.env.DB.prepare(
    `select a.account_sub from artists a join publishers p on p.id = a.publisher_id
     where p.kind = 'artist' and p.slug = ?`,
  )
    .bind(slug)
    .first<string>('account_sub');
}

/** Gives an Account a limit of its own, audited. It applies from the Account's next draft. */
export async function setDraftQuota(
  c: AppContext,
  actor: Actor,
  accountSub: string,
  { limit }: DraftQuota,
): Promise<void> {
  const known = await c.env.DB.prepare('select 1 as known from artists where account_sub = ?').bind(accountSub).first();
  if (known === null) throw notFound('The Account');
  const change = { dailyLimit: limit, updatedAt: c.get('deps').now(), updatedBySub: actor.sub };
  const db = c.get('db');
  await db.batch([
    db
      .insert(draftQuotas)
      .values({ accountSub, ...change })
      .onConflictDoUpdate({ target: draftQuotas.accountSub, set: change }),
    auditStatement(c, {
      actorSub: actor.sub,
      action: 'draft-quota.set',
      targetId: accountSub,
      detail: { limit },
    }),
  ]);
}

/** Returns an Account to {@link DRAFT_QUOTA}, audited; one without a limit of its own stays as it is. */
export async function resetDraftQuota(c: AppContext, actor: Actor, accountSub: string): Promise<void> {
  await runChange(c.env.DB, {
    change: c.env.DB.prepare('delete from draft_quotas where account_sub = ?').bind(accountSub),
    records: [auditRecord(c, { actorSub: actor.sub, action: 'draft-quota.reset', targetId: accountSub })],
  });
}
