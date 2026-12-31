import { and, desc, eq, inArray, isNotNull, isNull, notInArray, or } from 'drizzle-orm';
import type { StoredDraftConfig } from './drafts.ts';
import type { Actor, AppContext } from '../context.ts';
import { artists, drafts, teamMembers, publishers, type DraftState } from '../db/schema.ts';
import type { PublisherView } from '../publishers/publishers.ts';

export interface DraftSummary {
  id: string;
  publisher: PublisherView;
  state: DraftState;
  generation: number;
  publishing?: boolean;
  title: string | null;
  updatedAt: string;
}

/** A scanned or prepared draft whose current generation was sent to be published, which nothing blocks or holds. */
function isPublishing(state: DraftState, generation: number, publication: StoredDraftConfig['publication']) {
  return (
    (state === 'SCANNED' || state === 'READY') &&
    publication?.generation === generation &&
    publication.blocked === undefined &&
    publication.heldBy === undefined
  );
}

/** Drafts the list page shows at most; the newest first. */
export const MAX_LISTED_DRAFTS = 200;

/**
 * The drafts the Account may author: those of its own Artist and of every Team it belongs to (any role may
 * author, docs/registry-spec.md section 3.4), newest first; only those of `publisherId` when given. Archived ones are
 * left out, and `archived` lists those alone.
 */
export async function listMyDrafts(
  c: AppContext,
  actor: Actor,
  options: { publisherId?: string | undefined; archived?: boolean; includePublication?: boolean } = {},
): Promise<DraftSummary[]> {
  const db = c.get('db');
  const ownArtist = db.select({ id: artists.publisherId }).from(artists).where(eq(artists.accountSub, actor.sub));
  const memberships = db
    .select({ id: teamMembers.teamId })
    .from(teamMembers)
    .where(eq(teamMembers.accountSub, actor.sub));
  const rows = await db
    .select({
      id: drafts.id,
      state: drafts.state,
      generation: drafts.generation,
      addOnReleaseId: drafts.addOnReleaseId,
      configJSON: drafts.configJSON,
      updatedAt: drafts.updatedAt,
      publisherId: publishers.id,
      kind: publishers.kind,
      slug: publishers.slug,
      displayName: publishers.displayName,
    })
    .from(drafts)
    .innerJoin(publishers, eq(publishers.id, drafts.publisherId))
    .where(
      and(
        eq(publishers.status, 'active'),
        or(inArray(drafts.publisherId, ownArtist), inArray(drafts.publisherId, memberships)),
        options.archived === true ? isNotNull(drafts.archivedAt) : isNull(drafts.archivedAt),
        options.publisherId === undefined ? undefined : eq(drafts.publisherId, options.publisherId),
      ),
    )
    .orderBy(desc(drafts.createdAt), desc(drafts.id))
    .limit(MAX_LISTED_DRAFTS);
  return rows.map((row) => {
    const { track, publication } = JSON.parse(row.configJSON) as StoredDraftConfig;
    return {
      id: row.id,
      publisher: { id: row.publisherId, kind: row.kind, slug: row.slug, displayName: row.displayName },
      state: row.state,
      generation: row.generation,
      title: track?.title ?? null,
      ...(options.includePublication &&
      row.addOnReleaseId === null &&
      isPublishing(row.state, row.generation, publication)
        ? { publishing: true }
        : {}),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  });
}

/** A draft started from a Package and not yet published, as the Package's edit page lists it. */
export interface PackageDraftSummary {
  id: string;
  state: DraftState;
  /** Sent to be published, which the Registry carries on to its release without the author. */
  publishing?: boolean;
  title: string | null;
}

/**
 * The drafts started from a Package that are still in progress, newest first (docs/registry-spec.md section
 * 3.4). Published ones are entries of the Package's draft by then, taken-down ones are gone, and archived ones are
 * left out.
 */
export async function listPackageDrafts(c: AppContext, packageId: string): Promise<PackageDraftSummary[]> {
  const rows = await c
    .get('db')
    .select({ id: drafts.id, state: drafts.state, generation: drafts.generation, configJSON: drafts.configJSON })
    .from(drafts)
    .where(
      and(
        eq(drafts.packageId, packageId),
        notInArray(drafts.state, ['PUBLISHED', 'YANKED']),
        isNull(drafts.archivedAt),
      ),
    )
    .orderBy(desc(drafts.createdAt), desc(drafts.id))
    .limit(MAX_LISTED_DRAFTS);
  return rows.map((row) => {
    const { track, publication } = JSON.parse(row.configJSON) as StoredDraftConfig;
    return {
      id: row.id,
      state: row.state,
      ...(isPublishing(row.state, row.generation, publication) ? { publishing: true } : {}),
      title: track?.title ?? null,
    };
  });
}
