import { sha256Hex } from '@be-music/shared-utils/hash';
import { and, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm';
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
  /** Left out, the invitation is open: the first Account to accept its link joins, one made for that included. */
  artistId: v.optional(v.pipe(v.string(), v.uuid())),
  role: v.picklist(TEAM_ROLES),
});

export const invitationAcceptSchema = v.strictObject({
  token: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/, 'An invitation token is 43 base64url characters.')),
});

export interface InvitationView {
  id: string;
  teamId: string;
  role: TeamRole;
  /** `null` for an open invitation, which whoever has the link may accept. */
  invitee: PublisherView | null;
  expiresAt: string;
}

/** Base64url without padding. */
export function base64URL(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** An owner invites any role, an admin only editors. */
function requireInvitable(actorRole: TeamRole, role: TeamRole): void {
  if (actorRole !== 'owner' && role !== 'editor') {
    throw forbidden('An admin invites editors only; an owner invites admins and owners.');
  }
}

/** The active Artist to invite, who is not a member yet. */
async function loadInvitee(c: AppContext, teamId: string, artistId: string) {
  const [invitee] = await c
    .get('db')
    .select({ id: publishers.id, slug: publishers.slug, displayName: publishers.displayName, sub: artists.accountSub })
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(publishers.id, artistId), eq(publishers.status, 'active')));
  if (invitee === undefined) throw notFound('The Artist');
  if ((await membershipRole(c, teamId, invitee.sub)) !== undefined) {
    throw new Problem(409, 'conflict', 'This Artist is already a member.');
  }
  return invitee;
}

/**
 * Invites the Account behind an Artist, or without one whoever gets the link, who may have no Account yet
 * (docs/registry-spec.md section 3.4). A newer invitation of the same Account replaces a pending one; open invitations
 * stand side by side, as each is for another person. The token is returned once, for the inviter to pass on; the
 * invitee accepts with it.
 */
export async function createInvitation(
  c: AppContext,
  actor: Actor,
  teamId: string,
  input: v.InferOutput<typeof invitationCreateSchema>,
): Promise<InvitationView & { token: string }> {
  const { role: actorRole, team } = await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.inviteMembers);
  requireInvitable(actorRole, input.role);
  const db = c.get('db');
  const invitee = input.artistId === undefined ? null : await loadInvitee(c, teamId, input.artistId);
  const { now, randomBytes } = c.get('deps');
  const token = base64URL(randomBytes(INVITATION_TOKEN_BYTES));
  const id = newId(c);
  const expiresAt = now() + INVITATION_TTL_MS;
  const invitation = db.insert(teamInvitations).values({
    id,
    teamId,
    inviteeAccountSub: invitee?.sub ?? null,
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
    detail: { artistId: invitee?.id ?? null, role: input.role },
  });
  const created = [invitation, audit].map((statement) => toStatement(c, statement));
  if (invitee === null) {
    await c.env.DB.batch(created);
  } else {
    const replaced = db
      .update(teamInvitations)
      .set({ status: 'revoked' })
      .where(
        and(
          eq(teamInvitations.teamId, teamId),
          eq(teamInvitations.inviteeAccountSub, invitee.sub),
          eq(teamInvitations.status, 'pending'),
        ),
      );
    await c.env.DB.batch([
      toStatement(c, replaced),
      ...created,
      noticeStatement(
        c.env.DB,
        invitationNotice({ id, team: team.displayName, role: input.role, recipient: invitee.sub, now: now() }),
      ),
    ]);
  }
  return {
    id,
    teamId,
    role: input.role,
    invitee:
      invitee === null
        ? null
        : { id: invitee.id, kind: 'artist', slug: invitee.slug, displayName: invitee.displayName },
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
    .leftJoin(artists, eq(artists.accountSub, teamInvitations.inviteeAccountSub))
    .leftJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(
      and(
        eq(teamInvitations.teamId, teamId),
        eq(teamInvitations.status, 'pending'),
        gt(teamInvitations.expiresAt, c.get('deps').now()),
        // An invitee whose Artist is gone must not read as an open invitation.
        or(isNull(teamInvitations.inviteeAccountSub), isNotNull(publishers.id)),
      ),
    )
    .orderBy(teamInvitations.id);
  return rows.map((row) => ({
    id: row.id,
    teamId,
    role: row.role,
    invitee:
      row.artistId === null || row.slug === null || row.displayName === null
        ? null
        : { id: row.artistId, kind: 'artist', slug: row.slug, displayName: row.displayName },
    expiresAt: new Date(row.expiresAt).toISOString(),
  }));
}

/** Takes back a pending invitation, whose link then no longer works. Whoever may make it may revoke it. */
export async function revokeInvitation(
  c: AppContext,
  actor: Actor,
  teamId: string,
  invitationId: string,
): Promise<void> {
  const { role: actorRole } = await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.inviteMembers);
  const db = c.get('db');
  const invitation = await db.query.teamInvitations.findFirst({
    where: and(eq(teamInvitations.id, invitationId), eq(teamInvitations.teamId, teamId)),
  });
  if (invitation === undefined) throw notFound('The invitation');
  requireInvitable(actorRole, invitation.role);
  const revoked = await runChange(c.env.DB, {
    change: toStatement(
      c,
      db
        .update(teamInvitations)
        .set({ status: 'revoked' })
        .where(and(eq(teamInvitations.id, invitationId), eq(teamInvitations.status, 'pending'))),
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: teamId,
        action: 'team.invitation.revoke',
        targetId: invitationId,
        detail: { role: invitation.role },
      }),
    ],
  });
  if (!revoked) throw new Problem(409, 'conflict', 'The invitation is no longer pending.');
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
   * `member`: the invitee is in the Team already. `used`: accepted, and the invitee has left since. `revoked`: a newer
   * invitation took its place, or it was taken back.
   */
  state: 'pending' | 'member' | 'expired' | 'used' | 'revoked';
}

/**
 * The invitation as its invitee; anyone else, and a wrong token, get 404, so an invitation's existence never leaks. The
 * invitee's notification has no token to give (only its hash is stored): on the Registry's own pages the signed-in
 * Account says enough who it is, so `token` may be left out there. An open invitation has no invitee before it is
 * accepted: its token is all there is to check, so it is always needed.
 */
async function invitationOf(c: AppContext, actor: Actor, invitationId: string, token: string | undefined) {
  const invitation = await c.get('db').query.teamInvitations.findFirst({
    where: eq(teamInvitations.id, invitationId),
  });
  if (
    invitation === undefined ||
    (invitation.inviteeAccountSub === null ? token === undefined : invitation.inviteeAccountSub !== actor.sub) ||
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
          ? 'revoked'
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
 * invitation that batch accepted, so a revocation that lands first wins, and so does the first of two Accounts to
 * accept an open invitation.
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
  // A member who tries an open link, such as its inviter, must not use it up.
  if ((await membershipRole(c, invitation.teamId, actor.sub)) !== undefined) {
    throw new Problem(409, 'conflict', 'You are already a member.');
  }
  const accepted = await runChange(c.env.DB, {
    change: toStatement(
      c,
      db
        .update(teamInvitations)
        .set({ status: 'accepted', inviteeAccountSub: actor.sub })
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
                accountSub: sql<string>`${actor.sub}`.as('account_sub'),
                role: teamInvitations.role,
                joinedAt: sql<number>`${now}`.as('joined_at'),
              })
              .from(teamInvitations)
              .where(
                and(
                  eq(teamInvitations.id, invitationId),
                  eq(teamInvitations.status, 'accepted'),
                  eq(teamInvitations.inviteeAccountSub, actor.sub),
                ),
              ),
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
