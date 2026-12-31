import { catalogTargetNames, type CatalogContext } from '../catalogs/build.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { SubscriptionKind } from '../db/schema.ts';

/** Why something is in an Account's library: a subscription that lists it, with its target's current name. */
export interface LibraryReason {
  kind: SubscriptionKind;
  id: string;
  name: string;
}

/** What a page asks about: an Artist, a Team, a Package, a track or a logical chart. */
export interface LibraryTarget {
  kind: SubscriptionKind;
  id: string;
}

/** The subscriptions that bring a track in: its own, its Artist's or Team's, or a Package's that holds it. */
const trackReasons = (id: '?2' | 'candidate.value') => `(target_kind = 'track' and target_id = ${id})
  or (target_kind in ('artist', 'team') and target_id in (
    select publisher_id from tracks where id = ${id}
    union select publisher_id from distributions where track_id = ${id}))
  or (target_kind = 'package' and target_id in (
    select p.id from packages p join package_entries pe on pe.edition_id = p.current_edition_id
      join releases r on r.id = pe.release_id join distributions d on d.id = r.distribution_id
    where d.track_id = ${id}))`;

/**
 * The subscriptions that bring the logical chart `?2` in: its own, its track's, its Artist's or Team's, or a
 * Package's whose current Edition holds a Release that delivers it and selects it.
 */
const CHART_REASONS = `(target_kind = 'chart' and target_id = ?2)
  or (target_kind = 'track' and target_id in (select track_id from charts where id = ?2))
  or (target_kind in ('artist', 'team') and target_id in (
    select t.publisher_id from charts c join tracks t on t.id = c.track_id where c.id = ?2
    union select d.publisher_id from charts c join distributions d on d.track_id = c.track_id where c.id = ?2))
  or (target_kind = 'package' and target_id in (
    select p.id from packages p join package_entries pe on pe.edition_id = p.current_edition_id
      join release_charts rc on rc.release_id = pe.release_id join chart_revisions cr on cr.id = rc.chart_revision_id
    where cr.chart_id = ?2 and (pe.selected_chart_ids_json is null
      or exists (select 1 from json_each(pe.selected_chart_ids_json) where value = ?2))))`;

/**
 * Why `target` is in the library of the Account `accountSub`, oldest subscription first; empty when it is not
 * (docs/registry-spec.md section 3.5, ADR 0061). An Artist, a Team or a Package is in it through its own
 * subscription. A track is in it through its own, through an Artist or a Team that delivers it, or through a Package
 * whose current Edition holds a Release of it. A chart is in it through its own, through its track's reasons, or
 * through a Package whose entry selects it. A subscription whose target can no longer be read (suspended, taken down)
 * gives no reason.
 */
export async function libraryReasons(
  ctx: CatalogContext,
  accountSub: string,
  target: LibraryTarget,
): Promise<LibraryReason[]> {
  const condition =
    target.kind === 'track'
      ? trackReasons('?2')
      : target.kind === 'chart'
        ? CHART_REASONS
        : `target_kind = ?3 and target_id = ?2`;
  const params = condition.includes('?3') ? [accountSub, target.id, target.kind] : [accountSub, target.id];
  const rows = await ctx.env.DB.prepare(
    `select target_kind, target_id from subscriptions where account_sub = ?1 and (${condition})
     order by created_at, target_kind, target_id`,
  )
    .bind(...params)
    .all<Row<'subscriptions', 'target_kind' | 'target_id'>>();
  const targets = rows.results.map((row) => ({ kind: row.target_kind, id: row.target_id }));
  const names = await catalogTargetNames(ctx, targets);
  return targets.flatMap((reason, index) => {
    const name = names[index];
    return name === undefined ? [] : [{ ...reason, name }];
  });
}

/** Check all visible package tracks together, ignoring subscriptions whose targets are no longer readable. */
export async function libraryTrackIds(
  ctx: CatalogContext,
  accountSub: string,
  ids: readonly string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await ctx.env.DB.prepare(`
    select candidate.value as track_id, s.target_kind, s.target_id
    from json_each(?2) candidate join subscriptions s on s.account_sub = ?1
    where (${trackReasons('candidate.value')})`)
    .bind(accountSub, JSON.stringify([...new Set(ids)]))
    .all<Row<'subscriptions', 'target_kind' | 'target_id'> & { track_id: Cell<'tracks', 'id'> }>();
  const names = await catalogTargetNames(
    ctx,
    rows.results.map((row) => ({ kind: row.target_kind, id: row.target_id })),
  );
  return new Set(rows.results.filter((_, i) => names[i] !== undefined).map((row) => row.track_id));
}
