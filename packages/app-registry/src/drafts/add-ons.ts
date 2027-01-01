import { auditRecord } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange, type Change } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { AddOnPolicy } from '../db/schema.ts';
import { mayPublishFor, publisherAllows } from './access.ts';
import { notFound } from '../http/problem.ts';

export type AddOnBase = Row<'releases', 'revision' | 'manifest_key' | 'metadata_manifest_digest'> &
  Row<'tracks', 'title' | 'artist' | 'genre' | 'publisher_id' | 'add_on_policy'> & {
    release_id: Cell<'releases', 'id'>;
    distribution_id: Cell<'distributions', 'id'>;
    track_id: Cell<'tracks', 'id'>;
  };

const BASE_SELECT = `select r.id as release_id, d.id as distribution_id, r.revision, r.manifest_key, r.metadata_manifest_digest,
  t.id as track_id, t.title, t.artist, t.genre, t.publisher_id, t.add_on_policy
  from tracks t join distributions d on d.track_id = t.id and d.publisher_id = t.publisher_id
  join releases r on r.distribution_id = d.id join drafts root on root.id = r.draft_id
  join publishers p on p.id = t.publisher_id`;

const BASE_AVAILABLE = `root.add_on_release_id is null and r.state = 'published' and r.held_at is null and r.visibility = 'public' and p.status = 'active'`;

/** The current primary BMS, as offered on its track page. */
export async function addOnBaseForTrack(db: D1Database, trackId: string): Promise<AddOnBase | null> {
  return db
    .prepare(`${BASE_SELECT} where t.id = ? and d.current_release_id = r.id and ${BASE_AVAILABLE}
    order by r.published_at, r.id limit 1`)
    .bind(trackId)
    .first<AddOnBase>();
}

/** The immutable main BMS selected when this upload started. */
export async function addOnBaseForRelease(db: D1Database, releaseId: string): Promise<AddOnBase | null> {
  return db.prepare(`${BASE_SELECT} where r.id = ? and ${BASE_AVAILABLE}`).bind(releaseId).first<AddOnBase>();
}

/** The publication gate, also checked inside the release's compare-and-set. */
export const ADD_ON_MAY_PUBLISH = `(d.add_on_release_id is null or exists (
  select 1 from releases base join distributions bd on bd.id = base.distribution_id
    join tracks bt on bt.id = bd.track_id join publishers bp on bp.id = bt.publisher_id
  where base.id = d.add_on_release_id and base.state = 'published' and base.held_at is null
    and base.visibility = 'public' and bd.publisher_id = bt.publisher_id and bp.status = 'active'
    and not (d.add_on_review_generation is d.generation and d.add_on_review is 'rejected')
    and (bt.add_on_policy = 'open' or (bt.add_on_policy = 'approval'
      and d.add_on_review_generation = d.generation and d.add_on_review = 'approved'))
))`;

/**
 * Whether a prepared add-on (`drafts d`) waits for somebody else's decision: the review of the main BMS's publisher,
 * or a moderator's on a main BMS held for review. An author who may review it themself waits for nobody, and neither
 * does an add-on that was declined or whose main BMS is taken down, private or closed to add-ons.
 */
export const ADD_ON_AWAITS_DECISION = `exists (
  select 1 from releases base join distributions bd on bd.id = base.distribution_id
    join tracks bt on bt.id = bd.track_id join publishers bp on bp.id = bt.publisher_id
  where base.id = d.add_on_release_id and base.state = 'published' and base.visibility = 'public'
    and bp.status = 'active' and bt.add_on_policy <> 'closed'
    and not (d.add_on_review_generation is d.generation and d.add_on_review is 'rejected')
    and (base.held_at is not null or (bt.add_on_policy = 'approval' and d.add_on_review_generation is not d.generation
      and not ${mayPublishFor('bt.publisher_id', 'd.created_by_account_sub')}))
)`;

/** The track a Distribution publishes, or null for a registration not published yet. */
export async function trackOfDistribution(c: AppContext, distributionId: string | null): Promise<string | null> {
  if (distributionId === null) return null;
  const row = await c.env.DB.prepare('select track_id from distributions where id = ?')
    .bind(distributionId)
    .first<Row<'distributions', 'track_id'>>();
  return row?.track_id ?? null;
}

/** A track's add-on policy, or null when there is no such track. */
export async function addOnPolicyOf(db: D1Database, trackId: string): Promise<AddOnPolicy | null> {
  const row = await db
    .prepare('select add_on_policy from tracks where id = ?')
    .bind(trackId)
    .first<Row<'tracks', 'add_on_policy'>>();
  return row?.add_on_policy ?? null;
}

/** Changes intake for a track owned by the actor's Publisher. */
export async function setAddOnPolicy(c: AppContext, actor: Actor, trackId: string, policy: AddOnPolicy) {
  await runChange(c.env.DB, await addOnPolicyChange(c, actor, trackId, policy));
}

/** The change of {@link setAddOnPolicy}. With `publicReleaseId`, it is made only while that Release is public. */
export async function addOnPolicyChange(
  c: AppContext,
  actor: Actor,
  trackId: string,
  policy: AddOnPolicy,
  publicReleaseId?: string,
): Promise<Change> {
  const track = await c.env.DB.prepare('select publisher_id from tracks where id = ?')
    .bind(trackId)
    .first<Row<'tracks', 'publisher_id'>>();
  if (track === null || (await publisherAllows(c, actor, track.publisher_id, 'publish')) === undefined) {
    throw notFound('The track');
  }
  return {
    change: c.env.DB.prepare(
      `update tracks set add_on_policy = ?1 where id = ?2 and add_on_policy <> ?1
         and (?3 is null or exists (select 1 from releases where id = ?3 and visibility = 'public'))`,
    ).bind(policy, trackId, publicReleaseId ?? null),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: track.publisher_id,
        action: 'track.add-on-policy',
        targetId: trackId,
        detail: { policy },
      }),
    ],
  };
}

export async function pendingAddOns(db: D1Database, trackId: string) {
  const rows = await db
    .prepare(
      `select d.id, d.generation, p.display_name as author,
       coalesce(json_extract(d.config_json, '$.track.title'), t.title) as title
     from drafts d join releases r on r.id = d.add_on_release_id
     join distributions bd on bd.id = r.distribution_id join tracks t on t.id = bd.track_id
     join publishers p on p.id = d.publisher_id
     where t.id = ? and t.add_on_policy = 'approval' and d.state = 'READY'
       and d.add_on_review_generation is not d.generation and p.status = 'active'
     order by d.updated_at, d.id limit 50`,
    )
    .bind(trackId)
    .all<
      Row<'drafts', 'id' | 'generation'> & {
        author: Cell<'publishers', 'display_name'>;
        title: Cell<'tracks', 'title'>;
      }
    >();
  return rows.results;
}

export async function reviewAddOn(
  c: AppContext,
  actor: Actor,
  trackId: string,
  draftId: string,
  generation: number,
  decision: 'approved' | 'rejected',
) {
  const owner = await c.env.DB.prepare('select publisher_id from tracks where id = ?')
    .bind(trackId)
    .first<Row<'tracks', 'publisher_id'>>();
  if (owner === null || (await publisherAllows(c, actor, owner.publisher_id, 'publish')) === undefined) {
    throw notFound('The track');
  }
  const reviewed = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update drafts set add_on_review_generation = generation, add_on_review = ?4, updated_at = ?5
     where id = ?1 and generation = ?2 and state = 'READY' and add_on_review_generation is not generation
       and exists (select 1 from releases r join distributions bd on bd.id = r.distribution_id
         join tracks t on t.id = bd.track_id where r.id = drafts.add_on_release_id and t.id = ?3
           and t.add_on_policy = 'approval' and r.state = 'published' and r.held_at is null and r.visibility = 'public')`,
    ).bind(draftId, generation, trackId, decision, c.get('deps').now()),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: owner.publisher_id,
        action: 'draft.add-on-review',
        targetId: draftId,
        detail: { trackId, generation, decision },
      }),
    ],
  });
  if (!reviewed) throw notFound('The pending add-on registration');
}

/** The pending generation's main BMS owner may try it before making a decision. */
export async function requireAddOnReviewer(
  c: AppContext,
  actor: Actor,
  trackId: string,
  draftId: string,
  generation: number,
) {
  const row = await c.env.DB.prepare(
    `select t.publisher_id from drafts d join releases base on base.id = d.add_on_release_id
     join distributions bd on bd.id = base.distribution_id join tracks t on t.id = bd.track_id
     where t.id = ?1 and d.id = ?2 and d.generation = ?3 and d.state = 'READY'
       and d.add_on_review_generation is not d.generation and t.add_on_policy = 'approval'
       and base.state = 'published' and base.held_at is null and base.visibility = 'public'`,
  )
    .bind(trackId, draftId, generation)
    .first<Row<'tracks', 'publisher_id'>>();
  if (row === null || (await publisherAllows(c, actor, row.publisher_id, 'publish')) === undefined) {
    throw notFound('The pending add-on registration');
  }
}

/** An add-on's main BMS must stay available to read any of its published content. */
export function addOnSourceAvailable(releaseAlias: string): string {
  return `not exists (select 1 from drafts ad where ad.id = ${releaseAlias}.draft_id and ad.add_on_release_id is not null
    and not exists (select 1 from releases base join distributions bd on bd.id = base.distribution_id
      join publishers bp on bp.id = bd.publisher_id where base.id = ad.add_on_release_id
        and base.state = 'published' and base.visibility = 'public' and base.held_at is null and bp.status = 'active'))`;
}
