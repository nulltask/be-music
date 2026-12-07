import { catalogTargetName, type CatalogContext } from '../catalogs/build.ts';
import type { Actor, AppContext } from '../context.ts';
import { SUBSCRIPTION_KINDS, type SubscriptionKind } from '../db/schema.ts';
import { notFound } from '../http/problem.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A subscription's target from the path, or `undefined` when the kind or ID is not one. */
export function parseSubscriptionTarget(type: string, id: string): { kind: SubscriptionKind; id: string } | undefined {
  if (!(SUBSCRIPTION_KINDS as readonly string[]).includes(type) || !UUID.test(id)) return undefined;
  return { kind: type as SubscriptionKind, id };
}

export interface SubscriptionView {
  type: SubscriptionKind;
  id: string;
  /** The target's current name, or `null` once it can no longer be read (suspended, taken down). */
  name: string | null;
  catalogURL: string;
  subscribedAt: string;
}

const contextOf = (c: AppContext): CatalogContext => ({ env: c.env, now: c.get('deps').now });

const catalogURL = (c: AppContext, kind: SubscriptionKind, id: string) =>
  `${c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin}/v1/catalogs/${kind}/${id}`;

/**
 * The name of a target one may subscribe to now (docs/registry-spec.md section 8): an active Artist or Organization,
 * a Track, or a published public Compilation. `undefined` for anything else.
 */
async function subscribableName(c: AppContext, kind: SubscriptionKind, id: string): Promise<string | undefined> {
  const name = await catalogTargetName(contextOf(c), { kind, id });
  if (name === undefined || kind !== 'compilation') return name;
  const row = await c.env.DB.prepare(`select 1 from compilations where id = ? and visibility = 'public'`)
    .bind(id)
    .first();
  return row === null ? undefined : name;
}

function view(c: AppContext, row: SubscriptionRow, name: string | null): SubscriptionView {
  return {
    type: row.target_kind,
    id: row.target_id,
    name,
    catalogURL: catalogURL(c, row.target_kind, row.target_id),
    subscribedAt: new Date(row.created_at).toISOString(),
  };
}

interface SubscriptionRow {
  target_kind: SubscriptionKind;
  target_id: string;
  created_at: number;
}

/** The Account's subscriptions, oldest first, each with its target's current name (section 3.5). */
export async function listSubscriptions(c: AppContext, actor: Actor): Promise<SubscriptionView[]> {
  const rows = await c.env.DB.prepare(
    `select target_kind, target_id, created_at from subscriptions where account_sub = ?
     order by created_at, target_kind, target_id`,
  )
    .bind(actor.sub)
    .all<SubscriptionRow>();
  const views: SubscriptionView[] = [];
  for (const row of rows.results) {
    const name = await catalogTargetName(contextOf(c), { kind: row.target_kind, id: row.target_id });
    views.push(view(c, row, name ?? null));
  }
  return views;
}

/**
 * Subscribes the Account to a target (section 3.5). Subscribing again returns the existing subscription; `created`
 * tells the two apart. A target that does not exist or is not public is 404.
 */
export async function subscribe(
  c: AppContext,
  actor: Actor,
  kind: SubscriptionKind,
  id: string,
): Promise<{ subscription: SubscriptionView; created: boolean }> {
  const name = await subscribableName(c, kind, id);
  if (name === undefined) throw notFound('The subscription target');
  const DB = c.env.DB;
  const inserted = await DB.prepare(
    `insert or ignore into subscriptions (account_sub, target_kind, target_id, created_at) values (?, ?, ?, ?)`,
  )
    .bind(actor.sub, kind, id, c.get('deps').now())
    .run();
  const row = await DB.prepare(
    `select target_kind, target_id, created_at from subscriptions
     where account_sub = ? and target_kind = ? and target_id = ?`,
  )
    .bind(actor.sub, kind, id)
    .first<SubscriptionRow>();
  return { subscription: view(c, row!, name), created: inserted.meta.changes > 0 };
}

/** Unsubscribes; unsubscribing from what one does not follow changes nothing. History and records stay. */
export async function unsubscribe(c: AppContext, actor: Actor, kind: SubscriptionKind, id: string): Promise<void> {
  await c.env.DB.prepare('delete from subscriptions where account_sub = ? and target_kind = ? and target_id = ?')
    .bind(actor.sub, kind, id)
    .run();
}
