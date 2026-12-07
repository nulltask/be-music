import { and, eq } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import { artists, publishers, type OrganizationRole } from '../db/schema.ts';
import { forbidden, notFound } from '../http/problem.ts';
import { membershipRole } from '../publishers/organizations.ts';
import type { PublisherView } from '../publishers/publishers.ts';

/** What an Account may do on a Publisher's drafts (docs/registry-spec.md section 3.4). */
export type DraftAction = 'author' | 'publish';

const ORGANIZATION_ROLES_FOR: Record<DraftAction, readonly OrganizationRole[]> = {
  // Creating a draft, uploading and trying it: every member.
  author: ['owner', 'admin', 'editor'],
  // Publishing, updating and taking down: owners and admins.
  publish: ['owner', 'admin'],
};

/**
 * Whether the Account may do `action` for the Publisher: its own Artist, or an Organization where its current role
 * allows it. Read on every call, so leaving or demotion takes effect at once.
 */
export async function publisherAllows(
  c: AppContext,
  actor: Actor,
  publisherId: string,
  action: DraftAction,
): Promise<PublisherView | undefined> {
  const db = c.get('db');
  const [publisher] = await db
    .select({
      id: publishers.id,
      kind: publishers.kind,
      slug: publishers.slug,
      displayName: publishers.displayName,
      artistSub: artists.accountSub,
    })
    .from(publishers)
    .leftJoin(artists, eq(artists.publisherId, publishers.id))
    .where(and(eq(publishers.id, publisherId), eq(publishers.status, 'active')));
  if (publisher === undefined) return undefined;
  const { artistSub, ...view } = publisher;
  if (view.kind === 'artist') return artistSub === actor.sub ? view : undefined;
  const role = await membershipRole(c, publisherId, actor.sub);
  return role !== undefined && ORGANIZATION_ROLES_FOR[action].includes(role) ? view : undefined;
}

/** Like `publisherAllows`, answering 404 for a Publisher that does not exist and 403 for one the actor cannot use. */
export async function requirePublisher(c: AppContext, actor: Actor, publisherId: string, action: DraftAction) {
  const publisher = await publisherAllows(c, actor, publisherId, action);
  if (publisher !== undefined) return publisher;
  const [exists] = await c
    .get('db')
    .select({ id: publishers.id })
    .from(publishers)
    .where(and(eq(publishers.id, publisherId), eq(publishers.status, 'active')));
  if (exists === undefined) throw notFound('The Publisher');
  throw forbidden('You cannot register under this Publisher.');
}
