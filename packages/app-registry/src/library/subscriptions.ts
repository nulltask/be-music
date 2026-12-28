import { catalogTargetName, catalogTargetNames, chartRelease, type CatalogContext } from '../catalogs/build.ts';
import { SUBSCRIPTION_KINDS, type SubscriptionKind } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * What the subscription operations need: the bindings, a clock and the Registry's origin for catalog URLs. The API
 * builds it from a request; the `RegistryLibrary` entrypoint from its bindings.
 */
export interface LibraryContext extends CatalogContext {
  origin: string;
}

/**
 * A subscription's target from the path, or `undefined` when the kind or ID is not one. `compilation`, a Package's
 * kind before it was renamed, still names one, as players that predate the rename send it.
 */
export function parseSubscriptionTarget(type: string, id: string): { kind: SubscriptionKind; id: string } | undefined {
  const kind = type === 'compilation' ? 'package' : type;
  if (!(SUBSCRIPTION_KINDS as readonly string[]).includes(kind) || !UUID.test(id)) return undefined;
  return { kind: kind as SubscriptionKind, id };
}

export interface SubscriptionView {
  type: SubscriptionKind;
  id: string;
  /** The target's current name, or `null` once it can no longer be read (suspended, taken down). */
  name: string | null;
  catalogURL: string;
  subscribedAt: string;
}

const catalogURL = (ctx: LibraryContext, kind: SubscriptionKind, id: string) =>
  `${ctx.origin}/v0/catalogs/${kind}/${id}`;

/**
 * The name of a target one may subscribe to now (docs/registry-spec.md section 8): an active Artist or Team,
 * a Track, a published public Package, or a chart the latest listed Release of its Distribution delivers.
 * `undefined` for anything else.
 */
async function subscribableName(ctx: LibraryContext, kind: SubscriptionKind, id: string): Promise<string | undefined> {
  const name = await catalogTargetName(ctx, { kind, id });
  if (name === undefined) return undefined;
  if (kind === 'chart') return (await chartRelease(ctx, id)).length === 0 ? undefined : name;
  if (kind !== 'package') return name;
  const row = await ctx.env.DB.prepare(`select 1 from packages where id = ? and visibility = 'public'`)
    .bind(id)
    .first();
  return row === null ? undefined : name;
}

interface SubscriptionRow {
  target_kind: SubscriptionKind;
  target_id: string;
  created_at: number;
}

function view(ctx: LibraryContext, row: SubscriptionRow, name: string | null): SubscriptionView {
  return {
    type: row.target_kind,
    id: row.target_id,
    name,
    catalogURL: catalogURL(ctx, row.target_kind, row.target_id),
    subscribedAt: new Date(row.created_at).toISOString(),
  };
}

/** The Account's subscriptions, oldest first, each with its target's current name (section 3.5). */
export async function listSubscriptions(ctx: LibraryContext, accountSub: string): Promise<SubscriptionView[]> {
  const rows = await ctx.env.DB.prepare(
    `select target_kind, target_id, created_at from subscriptions where account_sub = ?
     order by created_at, target_kind, target_id`,
  )
    .bind(accountSub)
    .all<SubscriptionRow>();
  const names = await catalogTargetNames(
    ctx,
    rows.results.map((row) => ({ kind: row.target_kind, id: row.target_id })),
  );
  return rows.results.map((row, index) => view(ctx, row, names[index] ?? null));
}

const keyWhere = 'account_sub = ? and target_kind = ? and target_id = ?';
const revisionSQL = `select revision from subscription_revisions where ${keyWhere}`;

export async function subscriptionRevision(
  ctx: LibraryContext,
  accountSub: string,
  kind: SubscriptionKind,
  id: string,
): Promise<number> {
  return (await ctx.env.DB.prepare(revisionSQL).bind(accountSub, kind, id).first<number>('revision')) ?? 0;
}

// D1 runs a batch in one transaction. Even an unconditional legacy write advances the revision.
async function mutate(
  ctx: LibraryContext,
  accountSub: string,
  kind: SubscriptionKind,
  id: string,
  add: boolean,
  expected?: string,
) {
  const db = ctx.env.DB;
  const key = [accountSub, kind, id];
  if (expected !== undefined && (!/^(0|[1-9]\d*)$/.test(expected) || !Number.isSafeInteger(Number(expected)))) {
    throw new Problem(400, 'invalid-request', 'Invalid subscription revision.');
  }
  const revision = expected === undefined ? -1 : Number(expected);
  const guard = `(? = -1 or (${revisionSQL}) = ?)`;
  const condition = [revision, ...key, revision];
  const [, write, advance, read] = await db.batch([
    db
      .prepare(
        'insert or ignore into subscription_revisions (account_sub,target_kind,target_id,revision) values (?,?,?,0)',
      )
      .bind(...key),
    add
      ? db
          .prepare(
            `insert or ignore into subscriptions (account_sub,target_kind,target_id,created_at) select ?,?,?,? where ${guard}`,
          )
          .bind(...key, ctx.now(), ...condition)
      : db.prepare(`delete from subscriptions where ${keyWhere} and ${guard}`).bind(...key, ...condition),
    db
      .prepare(
        `update subscription_revisions set revision = revision + 1 where ${keyWhere} and (? = -1 or revision = ?)`,
      )
      .bind(...key, revision, revision),
    db.prepare(`select target_kind,target_id,created_at from subscriptions where ${keyWhere}`).bind(...key),
  ]);
  const row = read.results[0] as unknown as SubscriptionRow | undefined;
  if (!advance.meta.changes && Boolean(row) !== add) {
    throw new Problem(409, 'conflict', 'The subscription changed. Refresh the library and try again.');
  }
  return { row, created: write.meta.changes > 0 };
}

/**
 * Subscribes the Account to a target (section 3.5). Subscribing again returns the existing subscription; `created`
 * tells the two apart. A target that does not exist or is not public is 404.
 */
export async function subscribe(
  ctx: LibraryContext,
  accountSub: string,
  kind: SubscriptionKind,
  id: string,
  expected?: string,
): Promise<{ subscription: SubscriptionView; created: boolean }> {
  const name = await subscribableName(ctx, kind, id);
  if (name === undefined) throw notFound('The subscription target');
  const { row, created } = await mutate(ctx, accountSub, kind, id, true, expected);
  return { subscription: view(ctx, row!, name), created };
}

/** Unsubscribes; unsubscribing from what one does not follow changes nothing. History and records stay. */
export async function unsubscribe(
  ctx: LibraryContext,
  accountSub: string,
  kind: SubscriptionKind,
  id: string,
  expected?: string,
): Promise<void> {
  await mutate(ctx, accountSub, kind, id, false, expected);
}
