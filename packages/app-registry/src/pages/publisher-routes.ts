import { artistAvatarURL } from '../browse/browse.ts';
import type { Hono } from 'hono';
import { deliverOutbox } from '../api/v0-releases.ts';
import * as v from 'valibot';
import type { Actor, AppContext, AppEnv } from '../context.ts';
import type { Cell, Row } from '../db/rows.ts';
import { TEAM_ROLES } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { artistPatchSchema, ensureArtist, searchArtists, updateMyArtist } from '../publishers/artists.ts';
import { contextReturnPath, publisherContextCookie, publisherContextOf } from '../publishers/context.ts';
import { acceptInvitation, createInvitation, listInvitations } from '../publishers/invitations.ts';
import {
  changeMemberRole,
  createTeam,
  listMembers,
  listMyPublishers,
  TEAM_PERMISSIONS,
  teamCreateSchema,
  teamPatchSchema,
  removeMember,
  requireTeamRole,
  updateTeam,
} from '../publishers/teams.ts';
import { authorOrSignIn, frameFor, idParam, page, parse, seeOther, text } from './page-kit.ts';
import {
  putTeamAvatar,
  removeTeamAvatar,
  teamAvatarKey,
  teamAvatarResponse,
  teamAvatarVersion,
} from '../publishers/team-avatars.ts';
import { TEAMS_PATH, teamManagePath } from './layout.ts';
import { invitationBody, profileBody, teamManageBody, teamsBody, type TeamManageInput } from './publisher-pages.ts';
import { publisherText } from './publisher-text.ts';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The member's Account in a member route: its OIDC `sub`, printable ASCII as the API takes it. */
function accountParam(c: AppContext): string {
  const id = c.req.param('account') ?? '';
  if (!/^[\x21-\x7e]{1,255}$/.test(id)) throw new Problem(404, 'not-found', 'No such member.');
  return id;
}

/** The Team management page, with an invitation link to show this once. */
async function manageInput(c: AppContext, actor: Actor, teamId: string): Promise<TeamManageInput> {
  const { team, role } = await requireTeamRole(c, teamId, actor, TEAM_PERMISSIONS.readMembers);
  const mayInvite = (TEAM_PERMISSIONS.inviteMembers as readonly string[]).includes(role);
  const [members, invitations] = await Promise.all([
    listMembers(c, actor, teamId),
    mayInvite ? listInvitations(c, actor, teamId) : null,
  ]);
  return {
    team,
    role,
    issuer: c.env.AUTH_ISSUER,
    actorSub: actor.sub,
    members,
    invitations,
    avatarVersion: teamAvatarVersion(await teamAvatarKey(c, teamId)),
    ...(c.req.query('notice') === 'saved' ? { notice: 'saved' as const } : {}),
  };
}

/**
 * The Account's profile (`/settings`) and its Teams (`/teams`) (docs/registry-spec.md section 3.4): the pages over
 * the same operations as `/v0/me/artist` and `/v0/teams`, with their checks.
 */
export function mountPublisherPages(pages: Hono<AppEnv>): void {
  pages.get('/me', (c) => seeOther(c, '/settings'));

  // The context switcher: act as another of the Account's Publishers, then back to the page it was switched on.
  pages.post('/context', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const publisherId = text(form, 'publisherId');
    const context = await publisherContextOf(c, author.actor);
    if (context?.options.every((publisher) => publisher.id !== publisherId) ?? true) {
      throw new Problem(403, 'forbidden', 'You cannot act as this Publisher.');
    }
    c.header('set-cookie', publisherContextCookie(publisherId!, new URL(c.req.url).protocol === 'https:'));
    return seeOther(c, contextReturnPath(text(form, 'returnTo')));
  });

  pages.get('/settings', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const artist = await ensureArtist(c, author.actor);
    return page(
      c,
      frame,
      publisherText(frame.locale).settings,
      profileBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        artist,
        ...(c.req.query('notice') === 'saved' ? { notice: 'saved' as const } : {}),
      }),
    );
  });

  pages.get(TEAMS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const publishers = await listMyPublishers(c, author.actor);
    const notice = c.req.query('notice');
    return page(
      c,
      frame,
      publisherText(frame.locale).teamsTitle,
      teamsBody(frame.locale, { publishers, ...(notice === 'joined' || notice === 'left' ? { notice } : {}) }),
    );
  });

  pages.post('/settings/artist', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const bio = typeof form.get('bio') === 'string' ? (form.get('bio') as string).replace(/\r\n/g, '\n').trim() : '';
    const links = (text(form, 'links') ?? '')
      .split(/\s*\n\s*/)
      .map((link) => link.trim())
      .filter((link) => link !== '');
    await updateMyArtist(c, author.actor, parse(artistPatchSchema, { bio, links }));
    return seeOther(c, '/settings?notice=saved');
  });

  pages.post('/teams', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(teamCreateSchema, {
      slug: text(form, 'slug')?.toLowerCase(),
      displayName: text(form, 'displayName') ?? '',
    });
    const team = await createTeam(c, author.actor, input);
    // Made from the switcher's dialog, the Team becomes who the Account acts as, on the page it was made from.
    const returnTo = text(form, 'returnTo');
    if (returnTo === undefined) return seeOther(c, `/teams/${team.id}/manage`);
    c.header('set-cookie', publisherContextCookie(team.id, new URL(c.req.url).protocol === 'https:'));
    return seeOther(c, contextReturnPath(returnTo));
  });

  pages.get('/teams/:id/manage', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const input = await manageInput(c, author.actor, idParam(c));
    const frame = await frameFor(c, author.actor);
    return page(c, frame, input.team.displayName, teamManageBody(frame.locale, input));
  });

  pages.post('/teams/:id/settings', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const patch = parse(teamPatchSchema, {
      // Cleared, the slug goes back to the Team's ID.
      slug: text(form, 'slug')?.toLowerCase() ?? id,
      displayName: text(form, 'displayName') ?? '',
    });
    await updateTeam(c, author.actor, id, patch);
    deliverOutbox(c);
    return seeOther(c, `/teams/${id}/manage?notice=saved`);
  });

  pages.post('/teams/:id/avatar', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const file = (await c.req.formData()).get('avatar');
    const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
    await putTeamAvatar(c, author.actor, id, bytes);
    return seeOther(c, `${teamManagePath(id)}?notice=saved`);
  });

  pages.post('/teams/:id/avatar/remove', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    await removeTeamAvatar(c, author.actor, id);
    return seeOther(c, `${teamManagePath(id)}?notice=saved`);
  });

  // Public: every page that names a Team shows its avatar, signed in or not.
  pages.get('/teams/:slug/avatar', async (c) => {
    const response = await teamAvatarResponse(c, c.req.param('slug'));
    if (response === undefined) throw new Problem(404, 'not-found', 'No such Team.');
    return response;
  });

  pages.post('/teams/:id/members/:account/role', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const { role } = parse(v.strictObject({ role: v.picklist(TEAM_ROLES) }), { role: text(form, 'role') });
    await changeMemberRole(c, author.actor, id, accountParam(c), role);
    return seeOther(c, `/teams/${id}/manage?notice=saved`);
  });

  pages.post('/teams/:id/members/:account/remove', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const account = accountParam(c);
    await removeMember(c, author.actor, id, account);
    return seeOther(c, account === author.actor.sub ? `${TEAMS_PATH}?notice=left` : `/teams/${id}/manage?notice=saved`);
  });

  pages.get('/teams/:id/artist-suggestions', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    await requireTeamRole(c, idParam(c), author.actor, TEAM_PERMISSIONS.inviteMembers);
    const q = c.req.query('q')?.trim().replace(/^@/, '').slice(0, 64);
    c.header('cache-control', 'private, no-store');
    const items = q ? (await searchArtists(c, { q }, 8)).items : [];
    return c.json({
      items: items.map((a) => ({
        id: a.slug,
        label: a.displayName + ' · @' + a.slug,
        avatarURL: artistAvatarURL(c.env.AUTH_ISSUER, a.slug),
      })),
    });
  });
  // Show the invitation token once. Only its hash is stored.
  pages.post('/teams/:id/invitations', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const handle = (text(form, 'artist') ?? '').replace(/^@/, '').toLowerCase();
    const artist = await c.env.DB.prepare(
      `select id, display_name as name from publishers where kind = 'artist' and slug = ? and status = 'active'`,
    )
      .bind(handle)
      .first<Row<'publishers', 'id'> & { name: Cell<'publishers', 'display_name'> }>();
    if (artist === null) throw new Problem(404, 'not-found', 'No Artist has this handle.');
    const { role } = parse(v.strictObject({ role: v.picklist(TEAM_ROLES) }), { role: text(form, 'role') });
    const invitation = await createInvitation(c, author.actor, id, { artistId: artist.id, role });
    const link = new URL(`/invitations/${invitation.id}?token=${invitation.token}`, c.req.url).href;
    const input = await manageInput(c, author.actor, id);
    const frame = await frameFor(c, author.actor);
    return page(
      c,
      frame,
      input.team.displayName,
      teamManageBody(frame.locale, { ...input, invited: { name: artist.name, link } }),
    );
  });

  pages.get('/invitations/:id', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const token = c.req.query('token') ?? '';
    if (!TOKEN.test(token)) throw new Problem(404, 'not-found', 'No such invitation.');
    const frame = await frameFor(c, author.actor);
    return page(
      c,
      frame,
      publisherText(frame.locale).acceptHeading,
      invitationBody(frame.locale, { id: idParam(c), token }),
    );
  });

  pages.post('/invitations/:id/accept', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const token = text(await c.req.formData(), 'token') ?? '';
    if (!TOKEN.test(token)) throw new Problem(404, 'not-found', 'No such invitation.');
    await acceptInvitation(c, author.actor, idParam(c), token);
    return seeOther(c, `${TEAMS_PATH}?notice=joined`);
  });
}
