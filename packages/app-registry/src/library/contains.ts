import { catalogTargetName, type CatalogContext } from '../catalogs/build.ts';
import type { SubscriptionKind } from '../db/schema.ts';

/** Why something is in an Account's library: a subscription that lists it, with its target's current name. */
export interface LibraryReason {
  kind: SubscriptionKind;
  id: string;
  name: string;
}

/** What a page asks about: an Artist, a Team, a Package or a track. */
export interface LibraryTarget {
  kind: SubscriptionKind;
  id: string;
}

/**
 * Why `target` is in the library of the Account `accountSub`, oldest subscription first; empty when it is not
 * (docs/registry-spec.md section 3.5). An Artist, a Team or a Package is in it through its own subscription. A track
 * is in it through its own, through an Artist or a Team that delivers it, or through a Package whose current Edition
 * holds a Release of it. A subscription whose target can no longer be read (suspended, taken down) gives no reason.
 */
export async function libraryReasons(
  ctx: CatalogContext,
  accountSub: string,
  target: LibraryTarget,
): Promise<LibraryReason[]> {
  const rows =
    target.kind === 'track'
      ? await ctx.env.DB.prepare(
          `select target_kind, target_id from subscriptions where account_sub = ?1 and (
             (target_kind = 'track' and target_id = ?2)
             or (target_kind in ('artist', 'team') and target_id in (
               select publisher_id from tracks where id = ?2
               union select publisher_id from distributions where track_id = ?2))
             or (target_kind = 'package' and target_id in (
               select p.id from packages p join package_entries pe on pe.edition_id = p.current_edition_id
                 join releases r on r.id = pe.release_id join distributions d on d.id = r.distribution_id
               where d.track_id = ?2)))
           order by created_at, target_kind, target_id`,
        )
          .bind(accountSub, target.id)
          .all<{ target_kind: SubscriptionKind; target_id: string }>()
      : await ctx.env.DB.prepare(
          `select target_kind, target_id from subscriptions
           where account_sub = ?1 and target_kind = ?2 and target_id = ?3`,
        )
          .bind(accountSub, target.kind, target.id)
          .all<{ target_kind: SubscriptionKind; target_id: string }>();
  const reasons: LibraryReason[] = [];
  for (const row of rows.results) {
    const name = await catalogTargetName(ctx, { kind: row.target_kind, id: row.target_id });
    if (name !== undefined) reasons.push({ kind: row.target_kind, id: row.target_id, name });
  }
  return reasons;
}
