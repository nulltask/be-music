import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { ChangeRecord, runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { PublisherKind, TransferKind } from '../db/schema.ts';
import { mayPublishFor, publisherGate, publishersOf } from '../drafts/access.ts';
import { TRACKS_PER_PAGE } from '../drafts/tracks.ts';
import { notFound, Problem } from '../http/problem.ts';
import { transferAnswerNotice, transferOfferNotice } from '../notifications/notices.ts';
import type { PublisherView } from '../publishers/publishers.ts';

/**
 * Handing a Track or a Package over to another Publisher (docs/registry-spec.md section 3.9, ADR 0081). Those who may
 * publish for its Publisher offer it; it moves when somebody who may publish for the other one accepts. Nothing that
 * names the work changes its ID, so what linked to it finds it under its new Publisher.
 */

/**
 * Transfers one request may offer or decide: every track a page of the author's list shows. Each takes at most two of
 * the 1,000 queries D1 takes from a request, where a batch counts as one.
 */
export const MAX_BULK_TRANSFERS = TRACKS_PER_PAGE;

/** Transfers handled at the same time; the rest of a request waits for them. */
const TRANSFERS_IN_FLIGHT = 5;

/**
 * Why a work cannot move now: it is no longer its Publisher's, it was taken down (or never published), a moderator
 * holds it over a report, an update of it is in progress, or it is on offer already.
 */
export type TransferBlocker = 'gone' | 'taken-down' | 'held' | 'updating' | 'offered';

/** The Distributions that move with a Track: its Publisher's, and not the add-ons of others. */
const movingDistributions = (trackId: string, publisherId: string) =>
  `select md.id from distributions md where md.track_id = ${trackId} and md.publisher_id = ${publisherId}`;

/** The {@link TransferBlocker} of a work, or null, as an SQL expression over the expressions that name the work. */
function blockerOf(kind: string, targetId: string, publisherId: string): string {
  const moving = movingDistributions(targetId, publisherId);
  const active = (id: string) => `exists (select 1 from publishers bp where bp.id = ${id} and bp.status = 'active')`;
  return `case
    when not ${active(publisherId)} then 'gone'
    when ${kind} = 'package' then (case
      when not exists (select 1 from packages bk where bk.id = ${targetId} and bk.owner_publisher_id = ${publisherId})
        then 'gone'
      when exists (select 1 from packages bk where bk.id = ${targetId} and bk.state = 'yanked') then 'taken-down' end)
    when not exists (select 1 from tracks bt where bt.id = ${targetId} and bt.publisher_id = ${publisherId}) then 'gone'
    when exists (select 1 from releases br where br.distribution_id in (${moving}) and (br.held_at is not null
      or exists (select 1 from reports rp where rp.release_id = br.id and rp.status = 'open' and rp.held_at is not null)))
      then 'held'
    when not exists (select 1 from releases br where br.distribution_id in (${moving}) and br.state = 'published')
      then 'taken-down'
    when exists (select 1 from drafts bd where bd.distribution_id in (${moving}) and bd.archived_at is null
      and bd.state not in ('PUBLISHED', 'YANKED')) then 'updating'
  end`;
}

/** A work as the form that offers it lists it. */
export interface TransferCandidate {
  kind: TransferKind;
  id: string;
  title: string;
  publisher: PublisherView;
  blocker: TransferBlocker | null;
}

/** The Tracks that the author's list selected, by their latest Releases. */
export async function tracksOfReleases(c: AppContext, releaseIds: readonly string[]): Promise<string[]> {
  if (releaseIds.length === 0) return [];
  const { results } = await c.env.DB.prepare(
    `select distinct d.track_id from releases r join distributions d on d.id = r.distribution_id
     where r.id in (select value from json_each(?))`,
  )
    .bind(JSON.stringify(releaseIds))
    .all<Row<'distributions', 'track_id'>>();
  return results.map((row) => row.track_id);
}

/** The works among those named that the actor may hand over, by title; the others are left out. */
export async function transferCandidates(
  c: AppContext,
  actor: Actor,
  works: readonly { kind: TransferKind; id: string }[],
): Promise<TransferCandidate[]> {
  const { results } = await c.env.DB.prepare(
    `with works as (
       select 'track' as kind, t.id, t.title, t.publisher_id from tracks t
         where t.id in (select json_extract(value, '$.id') from json_each(?1) where json_extract(value, '$.kind') = 'track')
       union all
       select 'package', k.id, k.title, k.owner_publisher_id from packages k
         where k.id in (select json_extract(value, '$.id') from json_each(?1) where json_extract(value, '$.kind') = 'package'))
     select w.kind, w.id, w.title, p.id as publisher_id, p.kind as publisher_kind, p.slug, p.display_name,
       case when exists (select 1 from transfers x where x.kind = w.kind and x.target_id = w.id and x.status = 'pending')
         then 'offered' else ${blockerOf('w.kind', 'w.id', 'w.publisher_id')} end as blocker
     from works w join publishers p on p.id = w.publisher_id
     where ${mayPublishFor('w.publisher_id', '?2')} order by w.kind desc, w.title, w.id`,
  )
    .bind(JSON.stringify(works.map(({ kind, id }) => ({ kind, id }))), actor.sub)
    .all<
      Row<'tracks', 'id' | 'title' | 'publisher_id'> &
        Row<'publishers', 'slug' | 'display_name'> & {
          kind: Cell<'transfers', 'kind'>;
          publisher_kind: Cell<'publishers', 'kind'>;
          blocker: TransferBlocker | null;
        }
    >();
  return results.map((row) => ({
    kind: row.kind,
    id: row.id,
    title: row.title,
    publisher: { id: row.publisher_id, kind: row.publisher_kind, slug: row.slug, displayName: row.display_name },
    blocker: row.blocker,
  }));
}

/**
 * The Publisher an author names as the recipient: `@handle` or a slug (an Artist's before a Team's), `teams/slug`,
 * `artists/slug`, or the address of a public page of this Registry.
 */
export function parseRecipient(text: string, origin: string): { kind: PublisherKind | undefined; slug: string } {
  let named = text.trim();
  if (/^https?:\/\//i.test(named) && URL.canParse(named)) {
    const url = new URL(named);
    // Another site's address names nobody here; as a slug it finds nobody.
    if (url.origin === origin) named = url.pathname;
  }
  const path = /^\/?(artist|team)s\/([^/]+)/.exec(named);
  if (path === null) return { kind: undefined, slug: named.replace(/^@/, '').toLowerCase() };
  let slug = path[2]!;
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // Not an address of ours: it finds nobody as it stands.
  }
  return { kind: path[1] as PublisherKind, slug: slug.replace(/^@/, '').toLowerCase() };
}

/** The active Publisher a {@link parseRecipient} text names. */
export async function findRecipient(c: AppContext, text: string): Promise<PublisherView | undefined> {
  const { kind, slug } = parseRecipient(text, c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin);
  const row = await c.env.DB.prepare(
    `select id, kind, slug, display_name from publishers
     where slug = ?1 and status = 'active' and (?2 is null or kind = ?2) order by kind limit 1`,
  )
    .bind(slug, kind ?? null)
    .first<Row<'publishers', 'id' | 'kind' | 'slug' | 'display_name'>>();
  return row === null ? undefined : { id: row.id, kind: row.kind, slug: row.slug, displayName: row.display_name };
}

/** Runs `change` for each of `items`, a few at a time; returns those it refused with a {@link Problem}. */
async function inBulk<Item>(items: readonly Item[], change: (item: Item) => Promise<void>): Promise<Item[]> {
  if (items.length > MAX_BULK_TRANSFERS)
    throw new Problem(422, 'invalid-body', `Choose at most ${MAX_BULK_TRANSFERS} items at a time.`);
  const failed: Item[] = [];
  for (let start = 0; start < items.length; start += TRANSFERS_IN_FLIGHT) {
    await Promise.all(
      items.slice(start, start + TRANSFERS_IN_FLIGHT).map(async (item) => {
        try {
          await change(item);
        } catch (error) {
          if (!(error instanceof Problem)) throw error;
          failed.push(item);
        }
      }),
    );
  }
  return failed;
}

/**
 * Offers each work to the recipient, on its own: one that cannot move now leaves the others offered. Returns those not
 * offered. Nothing moves until the recipient accepts.
 */
export async function offerTransfers(
  c: AppContext,
  actor: Actor,
  works: readonly { kind: TransferKind; id: string }[],
  recipient: PublisherView,
): Promise<{ failed: { kind: TransferKind; id: string }[] }> {
  const candidates = await transferCandidates(c, actor, works);
  const failed = works.filter(({ kind, id }) => !candidates.some((work) => work.kind === kind && work.id === id));
  failed.push(...(await inBulk(candidates, (work) => offerTransfer(c, actor, work, recipient))));
  return { failed };
}

async function offerTransfer(
  c: AppContext,
  actor: Actor,
  { kind, id: targetId, title, publisher }: TransferCandidate,
  recipient: PublisherView,
): Promise<void> {
  const DB = c.env.DB;
  const id = newId(c);
  const now = c.get('deps').now();
  const offered = await runChange(DB, {
    change: DB.prepare(
      `insert into transfers (id, kind, target_id, from_publisher_id, to_publisher_id, status, offered_by_account_sub,
         created_at)
       select ?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7
       where ?4 <> ?5 and ${mayPublishFor('?4', '?6')}
         and exists (select 1 from publishers where id = ?5 and status = 'active')
         and ${blockerOf('?2', '?3', '?4')} is null
       on conflict (kind, target_id) where status = 'pending' do nothing`,
    ).bind(id, kind, targetId, publisher.id, recipient.id, actor.sub, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: publisher.id,
        action: 'transfer.offer',
        targetId,
        detail: { transferId: id, kind, to: recipient.id },
      }),
    ],
    notice: transferOfferNotice({ id, kind, title, from: publisher, to: recipient, actor: actor.sub, now }),
  });
  if (!offered) throw new Problem(409, 'invalid-state', 'This cannot be transferred now.');
}

/** An offer that waits for its answer. */
export interface TransferView {
  id: string;
  kind: TransferKind;
  targetId: string;
  title: string;
  from: PublisherView;
  to: PublisherView;
  /** Who can reach the work now; `null` for a Package not published yet. */
  visibility: 'public' | 'unlisted' | 'private' | null;
  /** A Package's slug, which names its public page. */
  slug: string | null;
  blocker: TransferBlocker | null;
  createdAt: string;
}

type PublisherColumns<Side extends 'from' | 'to'> = {
  [Column in `${Side}_${'id' | 'slug' | 'name'}`]: string;
} & { [Column in `${Side}_kind`]: PublisherKind };

type TransferRow = Row<'transfers', 'id' | 'kind' | 'target_id' | 'created_at'> & {
  title: Cell<'tracks', 'title'> | null;
  slug: Cell<'packages', 'slug'> | null;
  visibility: TransferView['visibility'];
  blocker: TransferBlocker | null;
} & PublisherColumns<'from'> &
  PublisherColumns<'to'>;

const publisherColumnsOf = (alias: string, side: 'from' | 'to') =>
  `${alias}.id as ${side}_id, ${alias}.kind as ${side}_kind, ${alias}.slug as ${side}_slug,
   ${alias}.display_name as ${side}_name`;

/**
 * The offers that wait for an answer: those to the Publishers the actor may publish for (`incoming`), or those from
 * them, the oldest first. At most one request's worth, with how many there are.
 */
export async function pendingTransfers(
  c: AppContext,
  actor: Actor,
  direction: 'incoming' | 'outgoing',
): Promise<{ items: TransferView[]; total: number }> {
  const mine = direction === 'incoming' ? 'x.to_publisher_id' : 'x.from_publisher_id';
  const [rows, total] = await Promise.all([
    c.env.DB.prepare(
      `select x.id, x.kind, x.target_id, x.created_at, coalesce(t.title, k.title) as title, k.slug,
         ${publisherColumnsOf('f', 'from')}, ${publisherColumnsOf('o', 'to')},
         case when x.kind = 'package' then (case when k.state = 'published' then k.visibility end)
           else (select r.visibility from distributions d join releases r on r.id = d.current_release_id
             where d.track_id = x.target_id and d.publisher_id = x.from_publisher_id
             order by d.created_at, d.id limit 1) end as visibility,
         ${blockerOf('x.kind', 'x.target_id', 'x.from_publisher_id')} as blocker
       from transfers x join publishers f on f.id = x.from_publisher_id join publishers o on o.id = x.to_publisher_id
         left join tracks t on x.kind = 'track' and t.id = x.target_id
         left join packages k on x.kind = 'package' and k.id = x.target_id
       where x.status = 'pending' and ${mine} in (${publishersOf('?1')})
       order by x.created_at, x.id limit ${MAX_BULK_TRANSFERS}`,
    )
      .bind(actor.sub)
      .all<TransferRow>(),
    countPending(c, actor, mine),
  ]);
  const items = rows.results.map((row): TransferView => ({
    id: row.id,
    kind: row.kind,
    targetId: row.target_id,
    title: row.title ?? '',
    from: { id: row.from_id, kind: row.from_kind, slug: row.from_slug, displayName: row.from_name },
    to: { id: row.to_id, kind: row.to_kind, slug: row.to_slug, displayName: row.to_name },
    visibility: row.visibility,
    slug: row.slug,
    blocker: row.blocker,
    createdAt: new Date(row.created_at).toISOString(),
  }));
  return { items, total };
}

async function countPending(c: AppContext, actor: Actor, mine: string): Promise<number> {
  return (await c.env.DB.prepare(
    `select count(*) as total from transfers x where x.status = 'pending' and ${mine} in (${publishersOf('?1')})`,
  )
    .bind(actor.sub)
    .first<number>('total'))!;
}

/** How many offers wait for the actor's answer, and how many of the actor's own wait for their recipient's. */
export interface TransferCounts {
  incoming: number;
  outgoing: number;
}

export async function transferCounts(c: AppContext, actor: Actor): Promise<TransferCounts> {
  const [incoming, outgoing] = await Promise.all([
    countPending(c, actor, 'x.to_publisher_id'),
    countPending(c, actor, 'x.from_publisher_id'),
  ]);
  return { incoming, outgoing };
}

export type TransferDecision = 'accept' | 'decline' | 'cancel';

/**
 * Accepts, declines or cancels each offer, on its own: one that cannot move now leaves the others decided. Returns
 * the offers that stay as they were.
 */
export async function decideTransfers(
  c: AppContext,
  actor: Actor,
  transferIds: readonly string[],
  decision: TransferDecision,
): Promise<{ failed: string[] }> {
  const allowed = publisherGate(c, actor, 'publish');
  return { failed: await inBulk([...new Set(transferIds)], (id) => decideTransfer(c, actor, id, decision, allowed)) };
}

const STATUS_OF = { accept: 'accepted', decline: 'declined', cancel: 'cancelled' } as const;

/** Anyone who may not decide an offer gets 404, so its existence never leaks. */
async function decideTransfer(
  c: AppContext,
  actor: Actor,
  id: string,
  decision: TransferDecision,
  allowed: ReturnType<typeof publisherGate>,
): Promise<void> {
  const DB = c.env.DB;
  const row = await DB.prepare(
    `select x.*, coalesce(t.title, k.title) as title from transfers x
       left join tracks t on x.kind = 'track' and t.id = x.target_id
       left join packages k on x.kind = 'package' and k.id = x.target_id where x.id = ?`,
  )
    .bind(id)
    .first<
      Row<
        'transfers',
        'kind' | 'target_id' | 'from_publisher_id' | 'to_publisher_id' | 'status' | 'offered_by_account_sub'
      > & { title: Cell<'tracks', 'title'> | null }
    >();
  const side = decision === 'cancel' ? 'from_publisher_id' : 'to_publisher_id';
  const publisher = row === null ? undefined : await allowed(row[side]);
  if (row === null || publisher === undefined) throw notFound('The transfer');
  if (row.status !== 'pending') throw new Problem(409, 'conflict', `The transfer was already ${row.status}.`);
  const now = c.get('deps').now();
  const move = { id, now, trackOrPackage: row.target_id, from: row.from_publisher_id, to: row.to_publisher_id };
  const accepting = decision === 'accept';
  const decided = await runChange(DB, {
    change: DB.prepare(
      `update transfers set status = ?2, decided_by_account_sub = ?3, decided_at = ?4
       where id = ?1 and status = 'pending' and ${mayPublishFor(`transfers.${side}`, '?3')}
         ${accepting ? `and ${blockerOf('transfers.kind', 'transfers.target_id', 'transfers.from_publisher_id')} is null` : ''}`,
    ).bind(id, STATUS_OF[decision], actor.sub, now),
    records: [
      ...(accepting ? [movedEvent(c, row.kind, move)] : []),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: publisher.id,
        action: `transfer.${decision}`,
        targetId: row.target_id,
        detail: { transferId: id, kind: row.kind, from: row.from_publisher_id, to: row.to_publisher_id },
      }),
    ],
    // Who cancels an offer needs no answer, and its recipient finds it gone.
    ...(decision === 'cancel'
      ? {}
      : {
          notice: transferAnswerNotice({
            id,
            kind: row.kind,
            title: row.title,
            accepted: accepting,
            to: publisher,
            recipient: row.offered_by_account_sub,
            actor: actor.sub,
            now,
          }),
        }),
    after: !accepting ? [] : row.kind === 'track' ? trackMoves(DB, move) : packageMoves(DB, move),
  });
  if (!decided) throw new Problem(409, 'invalid-state', 'This cannot be transferred now.');
}

interface Move {
  /** The accepted transfer, and when it was accepted. */
  id: string;
  now: number;
  trackOrPackage: string;
  from: string;
  to: string;
}

const movedEvent = (c: AppContext, kind: TransferKind, { trackOrPackage, from, to }: Move): ChangeRecord =>
  kind === 'track'
    ? outboxRecord(c, 'track.transferred', { trackId: trackOrPackage, fromPublisherId: from, toPublisherId: to })
    : outboxRecord(c, 'package.transferred', { packageId: trackOrPackage });

/**
 * The statements that move a work, each only if the batch's first accepted the transfer. They number their parameters
 * alike: the transfer, when it was accepted, the work, and the Publishers it goes from and to.
 */
const movesOf = (DB: D1Database, move: Move, statements: readonly string[]): D1PreparedStatement[] =>
  statements.map((sql) => DB.prepare(sql).bind(move.id, move.now, move.trackOrPackage, move.from, move.to));

/** Holds while the work is on its way, and names every parameter, as D1 refuses one that a statement leaves out. */
const ACCEPTED = `exists (select 1 from transfers x where x.id = ?1 and x.status = 'accepted' and x.decided_at = ?2
  and x.target_id = ?3 and x.from_publisher_id = ?4 and x.to_publisher_id = ?5)`;

/** Lets the Package `k` go on listing the Release `r`, of another Publisher from now on. */
const keepListed = (from: string, where: string) => `insert into release_package_grants
    (release_id, scope, package_id, granted_by_account_sub, created_at, revoked_at)
  select distinct r.id, 'specific_package', k.id, (select offered_by_account_sub from transfers where id = ?1), ?2, null
  from ${from}
  where ${where} and r.state = 'published' and r.visibility = 'public' and ${ACCEPTED}
    and (exists (select 1 from package_entries e where e.edition_id = k.current_edition_id and e.release_id = r.id)
      or exists (select 1 from package_draft_entries de where de.package_id = k.id and de.release_id = r.id))
  on conflict (release_id, scope, package_id) do update set revoked_at = null,
    granted_by_account_sub = excluded.granted_by_account_sub, created_at = excluded.created_at
  where revoked_at is not null`;

/**
 * Moves a Track with its Publisher's Distributions: their revisions' registrations, which the new Publisher updates and
 * takes down from now on, and their charts. The add-ons of others stay theirs, and the former Publisher's Packages go
 * on listing what is public.
 */
function trackMoves(DB: D1Database, move: Move): D1PreparedStatement[] {
  return movesOf(DB, move, [
    keepListed(
      `releases r join distributions d on d.id = r.distribution_id join packages k on k.owner_publisher_id = ?4`,
      `d.track_id = ?3 and d.publisher_id = ?4`,
    ),
    // The Package a registration was started from stays behind. What its author archived shows in the new list.
    `update drafts set publisher_id = ?5, package_id = null,
       archived_at = case when state = 'PUBLISHED' then null else archived_at end
     where publisher_id = ?4 and distribution_id in (${movingDistributions('?3', '?4')}) and ${ACCEPTED}`,
    `update charts set owner_publisher_id = ?5 where track_id = ?3 and owner_publisher_id = ?4 and ${ACCEPTED}`,
    `update distributions set publisher_id = ?5 where track_id = ?3 and publisher_id = ?4 and ${ACCEPTED}`,
    `update tracks set publisher_id = ?5 where id = ?3 and publisher_id = ?4 and ${ACCEPTED}`,
  ]);
}

/**
 * Moves a Package with its draft and its Editions; the public Releases of its former Publisher stay in it. The draft's
 * generation advances, so an edit form opened before cannot save over it.
 */
function packageMoves(DB: D1Database, move: Move): D1PreparedStatement[] {
  return movesOf(DB, move, [
    keepListed(
      `packages k join distributions d on d.publisher_id = ?4 join releases r on r.distribution_id = d.id`,
      `k.id = ?3`,
    ),
    `update drafts set package_id = null where package_id = ?3 and publisher_id = ?4 and ${ACCEPTED}`,
    `update package_drafts set generation = generation + 1 where package_id = ?3 and ${ACCEPTED}`,
    `update packages set owner_publisher_id = ?5, updated_at = ?2 where id = ?3 and owner_publisher_id = ?4
       and ${ACCEPTED}`,
  ]);
}
