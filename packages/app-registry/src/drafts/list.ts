import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import { artists, drafts, organizationMembers, publishers, type DraftState } from '../db/schema.ts';
import type { PublisherView } from '../publishers/publishers.ts';

export interface DraftSummary {
  id: string;
  publisher: PublisherView;
  state: DraftState;
  generation: number;
  title: string | null;
  updatedAt: string;
}

/** Drafts the list page shows at most; the newest first. */
export const MAX_LISTED_DRAFTS = 200;

/**
 * The drafts the Account may author: those of its own Artist and of every Organization it belongs to (any role may
 * author, docs/registry-spec.md section 3.4), newest first.
 */
export async function listMyDrafts(c: AppContext, actor: Actor, limit = MAX_LISTED_DRAFTS): Promise<DraftSummary[]> {
  const db = c.get('db');
  const ownArtist = db.select({ id: artists.publisherId }).from(artists).where(eq(artists.accountSub, actor.sub));
  const memberships = db
    .select({ id: organizationMembers.organizationId })
    .from(organizationMembers)
    .where(eq(organizationMembers.accountSub, actor.sub));
  const rows = await db
    .select({
      id: drafts.id,
      state: drafts.state,
      generation: drafts.generation,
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
      ),
    )
    .orderBy(desc(drafts.updatedAt), desc(drafts.id))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    publisher: { id: row.publisherId, kind: row.kind, slug: row.slug, displayName: row.displayName },
    state: row.state,
    generation: row.generation,
    title: (JSON.parse(row.configJSON) as { track?: { title?: string } }).track?.title ?? null,
    updatedAt: new Date(row.updatedAt).toISOString(),
  }));
}
