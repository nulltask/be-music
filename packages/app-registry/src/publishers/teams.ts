import { and, eq, isNull, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { auditRecord, auditStatement } from '../audit.ts';
import { toStatement } from '../d1.ts';
import { newId, type Actor, type AppContext, type RegistryData } from '../context.ts';
import { runChange } from '../db/change.ts';
import { artists, teamInvitations, teamMembers, teams, publishers, type TeamRole } from '../db/schema.ts';
import { displayNameSchema } from '../http/body.ts';
import { forbidden, notFound, Problem } from '../http/problem.ts';
import { publisherNameStatements } from './names.ts';
import {
  isUniqueViolation,
  page,
  publisherColumns,
  searchConditions,
  searchOrder,
  type PublisherView,
  type SearchQuery,
} from './publishers.ts';

export interface TeamView extends PublisherView {
  kind: 'team';
  createdAt: string;
}

/** Slugs that would read as a Registry page or role rather than a team's name. */
export const RESERVED_TEAM_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'artists',
  'be-music',
  'bemuse',
  'packages',
  'files',
  'me',
  'new',
  'official',
  'teams',
  'registry',
  'settings',
  'staff',
  'support',
  'system',
  'tables',
]);

/** A team's slug: 3 to 40 lowercase letters, digits and single hyphens, not starting or ending with one. */
export const teamSlugSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9](?:-?[a-z0-9]){2,39}$/, 'A slug is 3 to 40 lowercase letters, digits and single hyphens.'),
  v.check((value) => !RESERVED_TEAM_SLUGS.has(value), 'This slug is reserved.'),
);

/** The slug as searches match it: none when the ID stands in for it, whose hex digits would match unrelated queries. */
export const searchableSlug = (id: string, slug: string): string => (slug === id ? '' : slug);

export const teamCreateSchema = v.strictObject({
  /** Optional: the new Team's ID stands in for it. */
  slug: v.optional(teamSlugSchema),
  displayName: displayNameSchema,
});
export const teamPatchSchema = v.strictObject({
  slug: v.optional(teamSlugSchema),
  displayName: v.optional(displayNameSchema),
});

/** The roles that may do each team action (docs/registry-spec.md section 3.4). */
export const TEAM_PERMISSIONS = {
  editSettings: ['owner', 'admin'],
  readMembers: ['owner', 'admin', 'editor'],
  inviteMembers: ['owner', 'admin'],
  changeRoles: ['owner'],
} as const satisfies Record<string, readonly TeamRole[]>;

const teamColumns = { ...publisherColumns, createdAt: teams.createdAt };

function teamView(row: { id: string; slug: string; displayName: string; createdAt: number }): TeamView {
  return {
    id: row.id,
    kind: 'team',
    slug: row.slug,
    displayName: row.displayName,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

async function loadTeamRow(c: AppContext, id: string) {
  const [row] = await c
    .get('db')
    .select(teamColumns)
    .from(teams)
    .innerJoin(publishers, eq(publishers.id, teams.publisherId))
    .where(and(eq(publishers.id, id), eq(publishers.status, 'active')));
  return row;
}

export async function loadPublicTeam(c: AppContext, id: string): Promise<TeamView> {
  const row = await loadTeamRow(c, id);
  if (row === undefined) throw notFound('The Team');
  return teamView(row);
}

export async function searchTeams(c: AppContext, query: SearchQuery, limit: number) {
  const rows = await c
    .get('db')
    .select(teamColumns)
    .from(teams)
    .innerJoin(publishers, eq(publishers.id, teams.publisherId))
    .where(searchConditions('team', query))
    .orderBy(searchOrder)
    .limit(limit + 1);
  const result = page(rows, limit);
  return { items: result.items.map(teamView), nextCursor: result.nextCursor };
}

/** The Account's current role in the Team, read on every call so leaving or demotion takes effect at once. */
export async function membershipRole(c: RegistryData, teamId: string, sub: string) {
  const [row] = await c
    .get('db')
    .select({ role: teamMembers.role })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.accountSub, sub)));
  return row?.role;
}

/**
 * The Team and the actor's role, if that role is one of `allowed`. A non-member gets 404 for what only
 * members see and 403 otherwise, so membership-only data never shows a team's inner workings.
 */
export async function requireTeamRole(
  c: AppContext,
  teamId: string,
  actor: Actor,
  allowed: readonly TeamRole[],
): Promise<{ team: TeamView; role: TeamRole }> {
  const row = await loadTeamRow(c, teamId);
  if (row === undefined) throw notFound('The Team');
  const role = await membershipRole(c, teamId, actor.sub);
  if (role === undefined) throw forbidden('Only members of this Team can do this.');
  if (!allowed.includes(role)) throw forbidden(`A ${role} of this Team cannot do this.`);
  return { team: teamView(row), role };
}

export async function createTeam(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof teamCreateSchema>,
): Promise<TeamView> {
  const db = c.get('db');
  const now = c.get('deps').now();
  const id = newId(c);
  const slug = input.slug ?? id;
  try {
    await db.batch([
      db.insert(publishers).values({
        id,
        kind: 'team',
        slug,
        displayName: input.displayName,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(teams).values({ publisherId: id, createdByAccountSub: actor.sub, createdAt: now }),
      db.insert(teamMembers).values({ teamId: id, accountSub: actor.sub, role: 'owner', joinedAt: now }),
      auditStatement(c, { actorSub: actor.sub, publisherId: id, action: 'team.create', targetId: id }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw slugTaken();
    throw error;
  }
  return teamView({ id, slug, displayName: input.displayName, createdAt: now });
}

const slugTaken = () => new Problem(409, 'slug-taken', 'Another Team already uses this slug.');

/** Changes a Team's slug and name. A caller delivers the outbox after it, so the catalogs take a new name at once. */
export async function updateTeam(
  c: AppContext,
  actor: Actor,
  teamId: string,
  patch: v.InferOutput<typeof teamPatchSchema>,
): Promise<TeamView> {
  const { team } = await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.editSettings);
  const next = { slug: patch.slug ?? team.slug, displayName: patch.displayName ?? team.displayName };
  try {
    await c.env.DB.batch([
      ...publisherNameStatements(c, teamId, next),
      toStatement(
        c,
        auditStatement(c, {
          actorSub: actor.sub,
          publisherId: teamId,
          action: 'team.update',
          targetId: teamId,
          detail: { fields: Object.keys(patch) },
        }),
      ),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw slugTaken();
    throw error;
  }
  return { ...team, ...next };
}

export interface MemberView {
  /** The member's Account (its OIDC `sub`), the `:accountId` of the member routes. */
  accountId: string;
  role: TeamRole;
  joinedAt: string;
  /** The member's Artist, if the Account has opened the Registry. */
  artist: PublisherView | null;
}

export async function listMembers(c: AppContext, actor: Actor, teamId: string): Promise<MemberView[]> {
  await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.readMembers);
  const rows = await c
    .get('db')
    .select({
      accountSub: teamMembers.accountSub,
      role: teamMembers.role,
      joinedAt: teamMembers.joinedAt,
      artistId: publishers.id,
      slug: publishers.slug,
      displayName: publishers.displayName,
    })
    .from(teamMembers)
    .leftJoin(artists, eq(artists.accountSub, teamMembers.accountSub))
    .leftJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(eq(teamMembers.teamId, teamId))
    .orderBy(teamMembers.joinedAt, teamMembers.accountSub);
  return rows.map((row) => ({
    accountId: row.accountSub,
    role: row.role,
    joinedAt: new Date(row.joinedAt).toISOString(),
    artist:
      row.artistId === null || row.slug === null || row.displayName === null
        ? null
        : { id: row.artistId, kind: 'artist', slug: row.slug, displayName: row.displayName },
  }));
}

/**
 * Holds for a member row unless it is the Team's last owner: an update or delete guarded by it leaves the
 * last owner alone even when two requests race (docs/registry-spec.md section 3.4).
 */
function notLastOwner(teamId: string, sub: string) {
  return sql`(${teamMembers.role} <> 'owner' or exists (select 1 from ${teamMembers} as others where others.team_id = ${teamId} and others.role = 'owner' and others.account_sub <> ${sub}))`;
}

const lastOwner = () =>
  new Problem(409, 'last-owner', 'The last owner cannot leave or be demoted; make another member an owner first.');

/**
 * Revokes the open invitations `sub` made and, with the role it has now, could no longer make: whoever holds such a
 * link may join, so a member who was removed or demoted must not keep one. It reads the role left by the change before
 * it in the batch, so it does nothing after a refused one.
 */
function revokeLapsedInvitations(c: AppContext, teamId: string, sub: string) {
  return toStatement(
    c,
    c
      .get('db')
      .update(teamInvitations)
      .set({ status: 'revoked' })
      .where(
        and(
          eq(teamInvitations.teamId, teamId),
          eq(teamInvitations.invitedByAccountSub, sub),
          eq(teamInvitations.status, 'pending'),
          isNull(teamInvitations.inviteeAccountSub),
          sql`not exists (select 1 from ${teamMembers} as inviter where inviter.team_id = ${teamId} and inviter.account_sub = ${sub} and (inviter.role = 'owner' or (inviter.role = 'admin' and ${teamInvitations.role} = 'editor')))`,
        ),
      ),
  );
}

async function requireMember(c: AppContext, teamId: string, sub: string): Promise<TeamRole> {
  const role = await membershipRole(c, teamId, sub);
  if (role === undefined) throw notFound('The member');
  return role;
}

/** Changes a member's role. Only an owner changes roles; the last owner is never demoted. */
export async function changeMemberRole(
  c: AppContext,
  actor: Actor,
  teamId: string,
  targetSub: string,
  role: TeamRole,
): Promise<void> {
  await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.changeRoles);
  const previous = await requireMember(c, teamId, targetSub);
  if (previous === role) return;
  const db = c.get('db');
  const where = and(
    eq(teamMembers.teamId, teamId),
    eq(teamMembers.accountSub, targetSub),
    notLastOwner(teamId, targetSub),
  );
  const updated = await runChange(c.env.DB, {
    change: toStatement(c, db.update(teamMembers).set({ role }).where(where)),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: teamId,
        action: 'team.member.role',
        targetId: teamId,
        detail: { accountId: targetSub, from: previous, to: role },
      }),
    ],
    after: [revokeLapsedInvitations(c, teamId, targetSub)],
  });
  if (!updated) throw lastOwner();
}

/**
 * Removes a member: anyone may leave, an owner removes anyone, an admin removes editors. The last owner never leaves.
 */
export async function removeMember(c: AppContext, actor: Actor, teamId: string, targetSub: string): Promise<void> {
  const leaving = targetSub === actor.sub;
  const { role: actorRole } = await requireTeamRole(
    c,
    teamId,
    actor,
    leaving ? TEAM_PERMISSIONS.readMembers : TEAM_PERMISSIONS.inviteMembers,
  );
  const targetRole = await requireMember(c, teamId, targetSub);
  if (!leaving && actorRole === 'admin' && targetRole !== 'editor') {
    throw forbidden('An admin removes editors only; an owner removes admins and owners.');
  }
  const db = c.get('db');
  const removed = await runChange(c.env.DB, {
    change: toStatement(
      c,
      db
        .delete(teamMembers)
        .where(
          and(eq(teamMembers.teamId, teamId), eq(teamMembers.accountSub, targetSub), notLastOwner(teamId, targetSub)),
        ),
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: teamId,
        action: leaving ? 'team.member.leave' : 'team.member.remove',
        targetId: teamId,
        detail: { accountId: targetSub, role: targetRole },
      }),
    ],
    after: [revokeLapsedInvitations(c, teamId, targetSub)],
  });
  if (!removed) throw lastOwner();
}

export interface MyPublishers {
  artist: PublisherView | null;
  teams: (PublisherView & { role: TeamRole })[];
}

/** The Publishers an Account can publish as: its own Artist and the Teams it belongs to. */
export async function listMyPublishers(c: AppContext, actor: Actor): Promise<MyPublishers> {
  const db = c.get('db');
  const [artist] = await db
    .select(publisherColumns)
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(artists.accountSub, actor.sub), eq(publishers.status, 'active')));
  const rows = await db
    .select({ ...publisherColumns, role: teamMembers.role })
    .from(teamMembers)
    .innerJoin(publishers, eq(publishers.id, teamMembers.teamId))
    .where(and(eq(teamMembers.accountSub, actor.sub), eq(publishers.status, 'active')))
    .orderBy(publishers.displayName, publishers.id);
  return { artist: artist ?? null, teams: rows };
}
