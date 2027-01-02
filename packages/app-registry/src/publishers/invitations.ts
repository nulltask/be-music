import { sha256Hex } from '@be-music/shared-utils/hash';
import { and, eq, gt, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { auditRecord, auditStatement } from '../audit.ts';
import { toStatement } from '../d1.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { noticeStatement } from '@be-music/service-notifications';
import { runChange } from '../db/change.ts';
import { invitationNotice } from '../notifications/notices.ts';
import { artists, TEAM_ROLES, teamInvitations, teamMembers, publishers, type TeamRole } from '../db/schema.ts';
import { forbidden, notFound, Problem } from '../http/problem.ts';
import { loadPublicTeam, membershipRole, TEAM_PERMISSIONS, requireTeamRole, type TeamView } from './teams.ts';
import type { PublisherView } from './publishers.ts';

/** How long an invitation can be accepted. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Random bytes of an invitation token; only its SHA-256 is stored. */
export const INVITATION_TOKEN_BYTES = 32;

export const invitationCreateSchema = v.strictObject({
  artistId: v.pipe(v.string(), v.uuid()),
  role: v.picklist(TEAM_ROLES),
});

export const invitationAcceptSchema = v.strictObject({
  token: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/, 'An invitation token is 43 base64url characters.')),
});

export interface InvitationView {
  id: string;
  teamId: string;
  role: TeamRole;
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
  teamId: string,
  input: v.InferOutput<typeof invitationCreateSchema>,
): Promise<InvitationView & { token: string }> {
  const { role: actorRole, team } = await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.inviteMembers);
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
  if ((await membershipRole(c, teamId, invitee.sub)) !== undefined) {
    throw new Problem(409, 'conflict', 'This Artist is already a member.');
  }
  const { now, randomBytes } = c.get('deps');
  const token = base64URL(randomBytes(INVITATION_TOKEN_BYTES));
  const id = newId(c);
  const expiresAt = now() + INVITATION_TTL_MS;
  const revocation = db
    .update(teamInvitations)
    .set({ status: 'revoked' })
    .where(
      and(
        eq(teamInvitations.teamId, teamId),
        eq(teamInvitations.inviteeAccountSub, invitee.sub),
        eq(teamInvitations.status, 'pending'),
      ),
    );
  const invitation = db.insert(teamInvitations).values({
    id,
    teamId,
    inviteeAccountSub: invitee.sub,
    role: input.role,
    tokenHash: sha256Hex(token),
    invitedByAccountSub: actor.sub,
    createdAt: now(),
    expiresAt,
  });
  const audit = auditStatement(c, {
    actorSub: actor.sub,
    publisherId: teamId,
    action: 'team.invitation.create',
    targetId: id,
    detail: { artistId: invitee.id, role: input.role },
  });
  await c.env.DB.batch([
    ...[revocation, invitation, audit].map((statement) => toStatement(c, statement)),
    noticeStatement(
      c.env.DB,
      invitationNotice({ id, team: team.displayName, role: input.role, recipient: invitee.sub, now: now() }),
    ),
  ]);
  return {
    id,
    teamId,
    role: input.role,
    invitee: { id: invitee.id, kind: 'artist', slug: invitee.slug, displayName: invitee.displayName },
    expiresAt: new Date(expiresAt).toISOString(),
    token,
  };
}

/** The pending, unexpired invitations, for those who may invite. Tokens are never shown again. */
export async function listInvitations(c: AppContext, actor: Actor, teamId: string): Promise<InvitationView[]> {
  await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.inviteMembers);
  const rows = await c
    .get('db')
    .select({
      id: teamInvitations.id,
      role: teamInvitations.role,
      expiresAt: teamInvitations.expiresAt,
      artistId: publishers.id,
      slug: publishers.slug,
      displayName: publishers.displayName,
    })
    .from(teamInvitations)
    .innerJoin(artists, eq(artists.accountSub, teamInvitations.inviteeAccountSub))
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(
      and(
        eq(teamInvitations.teamId, teamId),
        eq(teamInvitations.status, 'pending'),
        gt(teamInvitations.expiresAt, c.get('deps').now()),
      ),
    )
    .orderBy(teamInvitations.id);
  return rows.map((row) => ({
    id: row.id,
    teamId,
    role: row.role,
    invitee: { id: row.artistId, kind: 'artist', slug: row.slug, displayName: row.displayName },
    expiresAt: new Date(row.expiresAt).toISOString(),
  }));
}

/** An invitation as its link shows it to its invitee. */
export interface InvitationOffer {
  id: string;
  team: TeamView;
  role: TeamRole;
  /** The display name of whoever invites; `null` without an Artist. */
  inviter: string | null;
  expiresAt: string;
  /**
   * `member`: the invitee is in the Team already. `used`: accepted, and the invitee has left since. `replaced`: a newer
   * invitation took its place.
   */
  state: 'pending' | 'member' | 'expired' | 'used' | 'replaced';
}

/**
 * The invitation as its invitee; anyone else, and a wrong token, get 404, so an invitation's existence never leaks. The
 * invitee's notification has no token to give (only its hash is stored): on the Registry's own pages the signed-in
 * Account says enough who it is, so `token` may be left out there.
 */
async function invitationOf(c: AppContext, actor: Actor, invitationId: string, token: string | undefined) {
  const invitation = await c.get('db').query.teamInvitations.findFirst({
    where: eq(teamInvitations.id, invitationId),
  });
  if (
    invitation === undefined ||
    invitation.inviteeAccountSub !== actor.sub ||
    (token !== undefined && invitation.tokenHash !== sha256Hex(token))
  ) {
    throw notFound('The invitation');
  }
  return invitation;
}

/** What an invitation link offers its invitee, and whether it can still be accepted. */
export async function loadInvitationOffer(
  c: AppContext,
  actor: Actor,
  invitationId: string,
  token: string | undefined,
): Promise<InvitationOffer> {
  const invitation = await invitationOf(c, actor, invitationId, token);
  const [team, role, [inviter]] = await Promise.all([
    loadPublicTeam(c, invitation.teamId),
    membershipRole(c, invitation.teamId, actor.sub),
    c
      .get('db')
      .select({ displayName: publishers.displayName })
      .from(artists)
      .innerJoin(publishers, eq(publishers.id, artists.publisherId))
      .where(and(eq(artists.accountSub, invitation.invitedByAccountSub), eq(publishers.status, 'active'))),
  ]);
  const state =
    role !== undefined
      ? 'member'
      : invitation.status === 'accepted'
        ? 'used'
        : invitation.status === 'revoked'
          ? 'replaced'
          : invitation.expiresAt <= c.get('deps').now()
            ? 'expired'
            : 'pending';
  return {
    id: invitation.id,
    team,
    role: invitation.role,
    inviter: inviter?.displayName ?? null,
    expiresAt: new Date(invitation.expiresAt).toISOString(),
    state,
  };
}

/**
 * Accepts an invitation as its invitee. Joining runs in the same batch as the acceptance and only for an
 * invitation that batch accepted, so a revocation that lands first wins.
 */
export async function acceptInvitation(
  c: AppContext,
  actor: Actor,
  invitationId: string,
  token: string | undefined,
): Promise<{ teamId: string; role: TeamRole }> {
  const db = c.get('db');
  const invitation = await invitationOf(c, actor, invitationId, token);
  if (invitation.status !== 'pending') {
    throw new Problem(409, 'conflict', `The invitation was already ${invitation.status}.`);
  }
  const now = c.get('deps').now();
  if (invitation.expiresAt <= now) throw new Problem(409, 'invitation-expired', 'The invitation has expired.');
  const accepted = await runChange(c.env.DB, {
    change: toStatement(
      c,
      db
        .update(teamInvitations)
        .set({ status: 'accepted' })
        .where(
          and(
            eq(teamInvitations.id, invitationId),
            eq(teamInvitations.status, 'pending'),
            gt(teamInvitations.expiresAt, now),
          ),
        ),
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: invitation.teamId,
        action: 'team.invitation.accept',
        targetId: invitationId,
        detail: { role: invitation.role },
      }),
    ],
    after: [
      toStatement(
        c,
        db
          .insert(teamMembers)
          .select(
            db
              .select({
                teamId: teamInvitations.teamId,
                accountSub: teamInvitations.inviteeAccountSub,
                role: teamInvitations.role,
                joinedAt: sql<number>`${now}`.as('joined_at'),
              })
              .from(teamInvitations)
              .where(and(eq(teamInvitations.id, invitationId), eq(teamInvitations.status, 'accepted'))),
          )
          .onConflictDoNothing(),
      ),
    ],
  });
  if (!accepted) {
    throw new Problem(409, 'conflict', 'The invitation is no longer pending.');
  }
  return { teamId: invitation.teamId, role: invitation.role };
}
