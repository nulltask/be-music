import { and, eq } from 'drizzle-orm';
import type { Actor, AppContext, RegistryData } from '../context.ts';
import { artists, publishers, type TeamRole } from '../db/schema.ts';
import { forbidden, notFound } from '../http/problem.ts';
import { membershipRole } from '../publishers/teams.ts';
import type { PublisherView } from '../publishers/publishers.ts';

/** What an Account may do on a Publisher's drafts (docs/registry-spec.md section 3.4). */
export type DraftAction = 'author' | 'publish';

const TEAM_ROLES_FOR: Record<DraftAction, readonly TeamRole[]> = {
  // Creating a draft, uploading and trying it: every member.
  author: ['owner', 'admin', 'editor'],
  // Publishing, updating and taking down: owners and admins.
  publish: ['owner', 'admin'],
};

/**
 * Whether the Account may do `action` for the Publisher: its own Artist, or a Team where its current role
 * allows it. Read on every call, so leaving or demotion takes effect at once.
 */
export async function publisherAllows(
  c: RegistryData,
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
  return role !== undefined && TEAM_ROLES_FOR[action].includes(role) ? view : undefined;
}

/**
 * {@link publisherAllows} for the many works of one request: it asks once for each Publisher, so a list of one
 * Publisher's works costs no query for each of them. Keep it no longer than the request.
 */
export function publisherGate(c: RegistryData, actor: Actor, action: DraftAction) {
  const answers = new Map<string, Promise<PublisherView | undefined>>();
  return (publisherId: string): Promise<PublisherView | undefined> => {
    const known = answers.get(publisherId);
    if (known !== undefined) return known;
    const answer = publisherAllows(c, actor, publisherId, action);
    answers.set(publisherId, answer);
    return answer;
  };
}

const PUBLISHING_ROLES = TEAM_ROLES_FOR.publish.map((role) => `'${role}'`).join(', ');

/**
 * The SQL condition that the Account may publish for the Publisher, as `publisherAllows` decides it; both are SQL
 * expressions of the statement around it.
 */
export const mayPublishFor = (publisherId: string, accountSub: string) =>
  `exists (select 1 from publishers p where p.id = ${publisherId} and p.status = 'active'
    and (exists (select 1 from artists a where a.publisher_id = p.id and a.account_sub = ${accountSub})
      or exists (select 1 from team_members m where m.team_id = p.id and m.account_sub = ${accountSub}
                 and m.role in (${PUBLISHING_ROLES}))))`;

/** An SQL query for the IDs of the Publishers the Account may publish for, as {@link mayPublishFor} decides it. */
export const publishersOf = (accountSub: string) =>
  `select p.id from publishers p where p.status = 'active' and p.id in (
    select publisher_id from artists where account_sub = ${accountSub}
    union select team_id from team_members where account_sub = ${accountSub}
      and role in (${PUBLISHING_ROLES}))`;

/**
 * Who reads a Publisher's works as Studio lists them: an Account that may author for it, or a moderator, who may read
 * every Publisher's and change none. The caller checks that a moderator is one (`requireModerator`).
 */
export type StudioReader = Actor | 'moderator';

/** What `readsStudioOf` takes as its Account: none for a moderator. */
export const readerSub = (reader: StudioReader): string | null => (reader === 'moderator' ? null : reader.sub);

/**
 * The SQL condition that the reader may see the works of `publisherId`, where `accountSub` is its `readerSub`. Without
 * an Account it holds only for the one Publisher `only` names, so no list ever spans the Publishers of others. It names
 * the few Publishers rather than asking of each row, so a list finds its rows by their Publisher and reads no others.
 */
export const readsStudioOf = (publisherId: string, accountSub: string, only: string) =>
  `${publisherId} in (select ${only} where ${accountSub} is null
    union all select publisher_id from artists where account_sub = ${accountSub}
    union all select team_id from team_members where account_sub = ${accountSub})`;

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
