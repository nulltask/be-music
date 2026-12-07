import { and, eq, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { auditIfChangedStatement, auditStatement } from '../audit.ts';
import { toStatement } from '../d1.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { artists, organizationMembers, organizations, publishers, type OrganizationRole } from '../db/schema.ts';
import { displayNameSchema } from '../http/body.ts';
import { forbidden, notFound, Problem } from '../http/problem.ts';
import {
  isUniqueViolation,
  page,
  publisherColumns,
  searchConditions,
  searchOrder,
  type PublisherView,
  type SearchQuery,
} from './publishers.ts';

export interface OrganizationView extends PublisherView {
  kind: 'organization';
  createdAt: string;
}

/** Slugs that would read as a Registry page or role rather than a team's name. */
export const RESERVED_ORGANIZATION_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'artists',
  'be-music',
  'bemuse',
  'compilations',
  'files',
  'me',
  'new',
  'official',
  'organizations',
  'registry',
  'settings',
  'staff',
  'support',
  'system',
  'tables',
]);

/** A team's slug: 3 to 40 lowercase letters, digits and single hyphens, not starting or ending with one. */
export const organizationSlugSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z0-9](?:-?[a-z0-9]){2,39}$/, 'A slug is 3 to 40 lowercase letters, digits and single hyphens.'),
  v.check((value) => !RESERVED_ORGANIZATION_SLUGS.has(value), 'This slug is reserved.'),
);

export const organizationCreateSchema = v.strictObject({
  slug: organizationSlugSchema,
  displayName: displayNameSchema,
});
export const organizationPatchSchema = v.strictObject({
  slug: v.optional(organizationSlugSchema),
  displayName: v.optional(displayNameSchema),
});

/** The roles that may do each organization action (docs/registry-spec.md section 3.4). */
export const ORGANIZATION_PERMISSIONS = {
  editSettings: ['owner', 'admin'],
  readMembers: ['owner', 'admin', 'editor'],
  inviteMembers: ['owner', 'admin'],
  changeRoles: ['owner'],
} as const satisfies Record<string, readonly OrganizationRole[]>;

const organizationColumns = { ...publisherColumns, createdAt: organizations.createdAt };

function organizationView(row: { id: string; slug: string; displayName: string; createdAt: number }): OrganizationView {
  return {
    id: row.id,
    kind: 'organization',
    slug: row.slug,
    displayName: row.displayName,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

async function loadOrganizationRow(c: AppContext, id: string) {
  const [row] = await c
    .get('db')
    .select(organizationColumns)
    .from(organizations)
    .innerJoin(publishers, eq(publishers.id, organizations.publisherId))
    .where(and(eq(publishers.id, id), eq(publishers.status, 'active')));
  return row;
}

export async function loadPublicOrganization(c: AppContext, id: string): Promise<OrganizationView> {
  const row = await loadOrganizationRow(c, id);
  if (row === undefined) throw notFound('The Organization');
  return organizationView(row);
}

export async function searchOrganizations(c: AppContext, query: SearchQuery, limit: number) {
  const rows = await c
    .get('db')
    .select(organizationColumns)
    .from(organizations)
    .innerJoin(publishers, eq(publishers.id, organizations.publisherId))
    .where(searchConditions('organization', query))
    .orderBy(searchOrder)
    .limit(limit + 1);
  const result = page(rows, limit);
  return { items: result.items.map(organizationView), nextCursor: result.nextCursor };
}

/** The Account's current role in the Organization, read on every call so leaving or demotion takes effect at once. */
export async function membershipRole(c: AppContext, organizationId: string, sub: string) {
  const [row] = await c
    .get('db')
    .select({ role: organizationMembers.role })
    .from(organizationMembers)
    .where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.accountSub, sub)));
  return row?.role;
}

/**
 * The Organization and the actor's role, if that role is one of `allowed`. A non-member gets 404 for what only
 * members see and 403 otherwise, so membership-only data never shows a team's inner workings.
 */
export async function requireOrganizationRole(
  c: AppContext,
  organizationId: string,
  actor: Actor,
  allowed: readonly OrganizationRole[],
): Promise<{ organization: OrganizationView; role: OrganizationRole }> {
  const row = await loadOrganizationRow(c, organizationId);
  if (row === undefined) throw notFound('The Organization');
  const role = await membershipRole(c, organizationId, actor.sub);
  if (role === undefined) throw forbidden('Only members of this Organization can do this.');
  if (!allowed.includes(role)) throw forbidden(`A ${role} of this Organization cannot do this.`);
  return { organization: organizationView(row), role };
}

export async function createOrganization(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof organizationCreateSchema>,
): Promise<OrganizationView> {
  const db = c.get('db');
  const now = c.get('deps').now();
  const id = newId(c);
  try {
    await db.batch([
      db.insert(publishers).values({
        id,
        kind: 'organization',
        slug: input.slug,
        displayName: input.displayName,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(organizations).values({ publisherId: id, createdByAccountSub: actor.sub, createdAt: now }),
      db
        .insert(organizationMembers)
        .values({ organizationId: id, accountSub: actor.sub, role: 'owner', joinedAt: now }),
      auditStatement(c, { actorSub: actor.sub, publisherId: id, action: 'organization.create', targetId: id }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw slugTaken();
    throw error;
  }
  return organizationView({ id, slug: input.slug, displayName: input.displayName, createdAt: now });
}

const slugTaken = () => new Problem(409, 'slug-taken', 'Another Organization already uses this slug.');

export async function updateOrganization(
  c: AppContext,
  actor: Actor,
  organizationId: string,
  patch: v.InferOutput<typeof organizationPatchSchema>,
): Promise<OrganizationView> {
  const { organization } = await requireOrganizationRole(
    c,
    organizationId,
    actor,
    ORGANIZATION_PERMISSIONS.editSettings,
  );
  const next = { slug: patch.slug ?? organization.slug, displayName: patch.displayName ?? organization.displayName };
  const db = c.get('db');
  try {
    await db.batch([
      db
        .update(publishers)
        .set({ ...next, updatedAt: c.get('deps').now() })
        .where(eq(publishers.id, organizationId)),
      auditStatement(c, {
        actorSub: actor.sub,
        publisherId: organizationId,
        action: 'organization.update',
        targetId: organizationId,
        detail: { fields: Object.keys(patch) },
      }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw slugTaken();
    throw error;
  }
  return { ...organization, ...next };
}

export interface MemberView {
  /** The member's Account (its OIDC `sub`), the `:accountId` of the member routes. */
  accountId: string;
  role: OrganizationRole;
  joinedAt: string;
  /** The member's Artist, if the Account has opened the Registry. */
  artist: PublisherView | null;
}

export async function listMembers(c: AppContext, actor: Actor, organizationId: string): Promise<MemberView[]> {
  await requireOrganizationRole(c, organizationId, actor, ORGANIZATION_PERMISSIONS.readMembers);
  const rows = await c
    .get('db')
    .select({
      accountSub: organizationMembers.accountSub,
      role: organizationMembers.role,
      joinedAt: organizationMembers.joinedAt,
      artistId: publishers.id,
      slug: publishers.slug,
      displayName: publishers.displayName,
    })
    .from(organizationMembers)
    .leftJoin(artists, eq(artists.accountSub, organizationMembers.accountSub))
    .leftJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(eq(organizationMembers.organizationId, organizationId))
    .orderBy(organizationMembers.joinedAt, organizationMembers.accountSub);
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
 * Holds for a member row unless it is the Organization's last owner: an update or delete guarded by it leaves the
 * last owner alone even when two requests race (docs/registry-spec.md section 3.4).
 */
function notLastOwner(organizationId: string, sub: string) {
  return sql`(${organizationMembers.role} <> 'owner' or exists (select 1 from ${organizationMembers} as others where others.organization_id = ${organizationId} and others.role = 'owner' and others.account_sub <> ${sub}))`;
}

const lastOwner = () =>
  new Problem(409, 'last-owner', 'The last owner cannot leave or be demoted; make another member an owner first.');

async function requireMember(c: AppContext, organizationId: string, sub: string): Promise<OrganizationRole> {
  const role = await membershipRole(c, organizationId, sub);
  if (role === undefined) throw notFound('The member');
  return role;
}

/** Changes a member's role. Only an owner changes roles; the last owner is never demoted. */
export async function changeMemberRole(
  c: AppContext,
  actor: Actor,
  organizationId: string,
  targetSub: string,
  role: OrganizationRole,
): Promise<void> {
  await requireOrganizationRole(c, organizationId, actor, ORGANIZATION_PERMISSIONS.changeRoles);
  const previous = await requireMember(c, organizationId, targetSub);
  if (previous === role) return;
  const db = c.get('db');
  const where = and(
    eq(organizationMembers.organizationId, organizationId),
    eq(organizationMembers.accountSub, targetSub),
    notLastOwner(organizationId, targetSub),
  );
  const [updated] = await c.env.DB.batch([
    toStatement(c, db.update(organizationMembers).set({ role }).where(where)),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: organizationId,
      action: 'organization.member.role',
      targetId: organizationId,
      detail: { accountId: targetSub, from: previous, to: role },
    }),
  ]);
  if (updated!.meta.changes === 0) throw lastOwner();
}

/**
 * Removes a member: anyone may leave, an owner removes anyone, an admin removes editors. The last owner never leaves.
 */
export async function removeMember(
  c: AppContext,
  actor: Actor,
  organizationId: string,
  targetSub: string,
): Promise<void> {
  const leaving = targetSub === actor.sub;
  const { role: actorRole } = await requireOrganizationRole(
    c,
    organizationId,
    actor,
    leaving ? ORGANIZATION_PERMISSIONS.readMembers : ORGANIZATION_PERMISSIONS.inviteMembers,
  );
  const targetRole = await requireMember(c, organizationId, targetSub);
  if (!leaving && actorRole === 'admin' && targetRole !== 'editor') {
    throw forbidden('An admin removes editors only; an owner removes admins and owners.');
  }
  const db = c.get('db');
  const [removed] = await c.env.DB.batch([
    toStatement(
      c,
      db
        .delete(organizationMembers)
        .where(
          and(
            eq(organizationMembers.organizationId, organizationId),
            eq(organizationMembers.accountSub, targetSub),
            notLastOwner(organizationId, targetSub),
          ),
        ),
    ),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: organizationId,
      action: leaving ? 'organization.member.leave' : 'organization.member.remove',
      targetId: organizationId,
      detail: { accountId: targetSub, role: targetRole },
    }),
  ]);
  if (removed!.meta.changes === 0) throw lastOwner();
}

export interface MyPublishers {
  artist: PublisherView | null;
  organizations: (PublisherView & { role: OrganizationRole })[];
}

/** The Publishers an Account can publish as: its own Artist and the Organizations it belongs to. */
export async function listMyPublishers(c: AppContext, actor: Actor): Promise<MyPublishers> {
  const db = c.get('db');
  const [artist] = await db
    .select(publisherColumns)
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(artists.accountSub, actor.sub), eq(publishers.status, 'active')));
  const rows = await db
    .select({ ...publisherColumns, role: organizationMembers.role })
    .from(organizationMembers)
    .innerJoin(publishers, eq(publishers.id, organizationMembers.organizationId))
    .where(and(eq(organizationMembers.accountSub, actor.sub), eq(publishers.status, 'active')))
    .orderBy(publishers.displayName, publishers.id);
  return { artist: artist ?? null, organizations: rows };
}
