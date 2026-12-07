import { sha256Hex } from '@be-music/shared-utils/hash';
import { and, eq, gt, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { auditIfChangedStatement, auditStatement } from '../audit.ts';
import { toStatement } from '../d1.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import {
  artists,
  ORGANIZATION_ROLES,
  organizationInvitations,
  organizationMembers,
  publishers,
  type OrganizationRole,
} from '../db/schema.ts';
import { forbidden, notFound, Problem } from '../http/problem.ts';
import { membershipRole, ORGANIZATION_PERMISSIONS, requireOrganizationRole } from './organizations.ts';
import type { PublisherView } from './publishers.ts';

/** How long an invitation can be accepted. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Random bytes of an invitation token; only its SHA-256 is stored. */
export const INVITATION_TOKEN_BYTES = 32;

export const invitationCreateSchema = v.strictObject({
  artistId: v.pipe(v.string(), v.uuid()),
  role: v.picklist(ORGANIZATION_ROLES),
});

export const invitationAcceptSchema = v.strictObject({
  token: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/, 'An invitation token is 43 base64url characters.')),
});

export interface InvitationView {
  id: string;
  organizationId: string;
  role: OrganizationRole;
  invitee: PublisherView;
  expiresAt: string;
}

/** Base64url without padding. */
export function base64URL(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Invites the Account behind an Artist (docs/registry-spec.md section 3.4): an owner invites any role, an admin only
 * editors. A newer invitation of the same Account replaces a pending one. The token is returned once, for the inviter
 * to pass on; the invitee accepts with it.
 */
export async function createInvitation(
  c: AppContext,
  actor: Actor,
  organizationId: string,
  input: v.InferOutput<typeof invitationCreateSchema>,
): Promise<InvitationView & { token: string }> {
  const { role: actorRole } = await requireOrganizationRole(
    c,
    organizationId,
    actor,
    ORGANIZATION_PERMISSIONS.inviteMembers,
  );
  if (actorRole !== 'owner' && input.role !== 'editor') {
    throw forbidden('An admin invites editors only; an owner invites admins and owners.');
  }
  const db = c.get('db');
  const [invitee] = await db
    .select({ id: publishers.id, slug: publishers.slug, displayName: publishers.displayName, sub: artists.accountSub })
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(publishers.id, input.artistId), eq(publishers.status, 'active')));
  if (invitee === undefined) throw notFound('The Artist');
  if ((await membershipRole(c, organizationId, invitee.sub)) !== undefined) {
    throw new Problem(409, 'conflict', 'This Artist is already a member.');
  }
  const { now, randomBytes } = c.get('deps');
  const token = base64URL(randomBytes(INVITATION_TOKEN_BYTES));
  const id = newId(c);
  const expiresAt = now() + INVITATION_TTL_MS;
  await db.batch([
    db
      .update(organizationInvitations)
      .set({ status: 'revoked' })
      .where(
        and(
          eq(organizationInvitations.organizationId, organizationId),
          eq(organizationInvitations.inviteeAccountSub, invitee.sub),
          eq(organizationInvitations.status, 'pending'),
        ),
      ),
    db.insert(organizationInvitations).values({
      id,
      organizationId,
      inviteeAccountSub: invitee.sub,
      role: input.role,
      tokenHash: sha256Hex(token),
      invitedByAccountSub: actor.sub,
      createdAt: now(),
      expiresAt,
    }),
    auditStatement(c, {
      actorSub: actor.sub,
      publisherId: organizationId,
      action: 'organization.invitation.create',
      targetId: id,
      detail: { artistId: invitee.id, role: input.role },
    }),
  ]);
  return {
    id,
    organizationId,
    role: input.role,
    invitee: { id: invitee.id, kind: 'artist', slug: invitee.slug, displayName: invitee.displayName },
    expiresAt: new Date(expiresAt).toISOString(),
    token,
  };
}

/** The pending, unexpired invitations, for those who may invite. Tokens are never shown again. */
export async function listInvitations(c: AppContext, actor: Actor, organizationId: string): Promise<InvitationView[]> {
  await requireOrganizationRole(c, organizationId, actor, ORGANIZATION_PERMISSIONS.inviteMembers);
  const rows = await c
    .get('db')
    .select({
      id: organizationInvitations.id,
      role: organizationInvitations.role,
      expiresAt: organizationInvitations.expiresAt,
      artistId: publishers.id,
      slug: publishers.slug,
      displayName: publishers.displayName,
    })
    .from(organizationInvitations)
    .innerJoin(artists, eq(artists.accountSub, organizationInvitations.inviteeAccountSub))
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(
      and(
        eq(organizationInvitations.organizationId, organizationId),
        eq(organizationInvitations.status, 'pending'),
        gt(organizationInvitations.expiresAt, c.get('deps').now()),
      ),
    )
    .orderBy(organizationInvitations.id);
  return rows.map((row) => ({
    id: row.id,
    organizationId,
    role: row.role,
    invitee: { id: row.artistId, kind: 'artist', slug: row.slug, displayName: row.displayName },
    expiresAt: new Date(row.expiresAt).toISOString(),
  }));
}

/**
 * Accepts an invitation as its invitee. Anyone else, and a wrong token, get 404, so an invitation's existence never
 * leaks. Joining runs in the same batch as the acceptance and only for an invitation that batch accepted, so a
 * revocation that lands first wins.
 */
export async function acceptInvitation(
  c: AppContext,
  actor: Actor,
  invitationId: string,
  token: string,
): Promise<{ organizationId: string; role: OrganizationRole }> {
  const db = c.get('db');
  const invitation = await db.query.organizationInvitations.findFirst({
    where: eq(organizationInvitations.id, invitationId),
  });
  if (
    invitation === undefined ||
    invitation.inviteeAccountSub !== actor.sub ||
    invitation.tokenHash !== sha256Hex(token)
  ) {
    throw notFound('The invitation');
  }
  if (invitation.status !== 'pending') {
    throw new Problem(409, 'conflict', `The invitation was already ${invitation.status}.`);
  }
  const now = c.get('deps').now();
  if (invitation.expiresAt <= now) throw new Problem(409, 'invitation-expired', 'The invitation has expired.');
  // The audit event follows the acceptance directly, so `changes()` is the acceptance's: a lost race records nothing.
  const [accepted] = await c.env.DB.batch([
    toStatement(
      c,
      db
        .update(organizationInvitations)
        .set({ status: 'accepted' })
        .where(
          and(
            eq(organizationInvitations.id, invitationId),
            eq(organizationInvitations.status, 'pending'),
            gt(organizationInvitations.expiresAt, now),
          ),
        ),
    ),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: invitation.organizationId,
      action: 'organization.invitation.accept',
      targetId: invitationId,
      detail: { role: invitation.role },
    }),
    toStatement(
      c,
      db
        .insert(organizationMembers)
        .select(
          db
            .select({
              organizationId: organizationInvitations.organizationId,
              accountSub: organizationInvitations.inviteeAccountSub,
              role: organizationInvitations.role,
              joinedAt: sql<number>`${now}`.as('joined_at'),
            })
            .from(organizationInvitations)
            .where(and(eq(organizationInvitations.id, invitationId), eq(organizationInvitations.status, 'accepted'))),
        )
        .onConflictDoNothing(),
    ),
  ]);
  if (accepted!.meta.changes === 0) {
    throw new Problem(409, 'conflict', 'The invitation is no longer pending.');
  }
  return { organizationId: invitation.organizationId, role: invitation.role };
}
