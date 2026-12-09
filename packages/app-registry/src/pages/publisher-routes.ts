import type { Hono } from 'hono';
import * as v from 'valibot';
import type { Actor, AppContext, AppEnv } from '../context.ts';
import { ORGANIZATION_ROLES } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { artistPatchSchema, ensureArtist, updateMyArtist } from '../publishers/artists.ts';
import { acceptInvitation, createInvitation, listInvitations } from '../publishers/invitations.ts';
import {
  changeMemberRole,
  createOrganization,
  listMembers,
  listMyPublishers,
  ORGANIZATION_PERMISSIONS,
  organizationCreateSchema,
  organizationPatchSchema,
  removeMember,
  requireOrganizationRole,
  updateOrganization,
} from '../publishers/organizations.ts';
import { authorOrSignIn, frameFor, idParam, page, parse, seeOther, text } from './page-kit.ts';
import {
  invitationBody,
  organizationManageBody,
  settingsBody,
  type OrganizationManageInput,
} from './publisher-pages.ts';
import { publisherText } from './publisher-text.ts';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The member's Account in a member route: its OIDC `sub`, printable ASCII as the API takes it. */
function accountParam(c: AppContext): string {
  const id = c.req.param('account') ?? '';
  if (!/^[\x21-\x7e]{1,255}$/.test(id)) throw new Problem(404, 'not-found', 'No such member.');
  return id;
}

/** The Organization management page, with an invitation link to show this once. */
async function manageInput(c: AppContext, actor: Actor, organizationId: string): Promise<OrganizationManageInput> {
  const { organization, role } = await requireOrganizationRole(
    c,
    organizationId,
    actor,
    ORGANIZATION_PERMISSIONS.readMembers,
  );
  const mayInvite = (ORGANIZATION_PERMISSIONS.inviteMembers as readonly string[]).includes(role);
  const [members, invitations] = await Promise.all([
    listMembers(c, actor, organizationId),
    mayInvite ? listInvitations(c, actor, organizationId) : null,
  ]);
  return {
    organization,
    role,
    actorSub: actor.sub,
    members,
    invitations,
    ...(c.req.query('notice') === 'saved' ? { notice: 'saved' as const } : {}),
  };
}

/**
 * The Account's profile and its Organizations (docs/registry-spec.md section 3.4): the pages over the same operations
 * as `/v1/me/artist` and `/v1/organizations`, with their checks.
 */
export function mountPublisherPages(pages: Hono<AppEnv>): void {
  pages.get('/me', (c) => seeOther(c, '/settings'));

  pages.get('/settings', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const [artist, publishers] = await Promise.all([ensureArtist(c, author.actor), listMyPublishers(c, author.actor)]);
    const notice = c.req.query('notice');
    return page(
      c,
      frame,
      publisherText(frame.locale).settings,
      settingsBody(frame.locale, {
        artist,
        publishers,
        ...(notice === 'saved' || notice === 'joined' || notice === 'left' ? { notice } : {}),
      }),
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

  pages.post('/organizations', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(organizationCreateSchema, {
      slug: (text(form, 'slug') ?? '').toLowerCase(),
      displayName: text(form, 'displayName') ?? '',
    });
    const organization = await createOrganization(c, author.actor, input);
    return seeOther(c, `/organizations/${organization.id}/manage`);
  });

  pages.get('/organizations/:id/manage', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const input = await manageInput(c, author.actor, idParam(c));
    const frame = await frameFor(c, author.actor);
    return page(c, frame, input.organization.displayName, organizationManageBody(frame.locale, input));
  });

  pages.post('/organizations/:id/settings', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const patch = parse(organizationPatchSchema, {
      slug: (text(form, 'slug') ?? '').toLowerCase(),
      displayName: text(form, 'displayName') ?? '',
    });
    await updateOrganization(c, author.actor, id, patch);
    return seeOther(c, `/organizations/${id}/manage?notice=saved`);
  });

  pages.post('/organizations/:id/members/:account/role', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const { role } = parse(v.strictObject({ role: v.picklist(ORGANIZATION_ROLES) }), { role: text(form, 'role') });
    await changeMemberRole(c, author.actor, id, accountParam(c), role);
    return seeOther(c, `/organizations/${id}/manage?notice=saved`);
  });

  pages.post('/organizations/:id/members/:account/remove', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const account = accountParam(c);
    await removeMember(c, author.actor, id, account);
    return seeOther(
      c,
      account === author.actor.sub ? '/settings?notice=left' : `/organizations/${id}/manage?notice=saved`,
    );
  });

  // The invitation's token is shown on the page that answers this form, once; it is never stored in the clear.
  pages.post('/organizations/:id/invitations', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const handle = (text(form, 'artist') ?? '').replace(/^@/, '').toLowerCase();
    const artist = await c.env.DB.prepare(
      `select id, display_name as name from publishers where kind = 'artist' and slug = ? and status = 'active'`,
    )
      .bind(handle)
      .first<{ id: string; name: string }>();
    if (artist === null) throw new Problem(404, 'not-found', 'No Artist has this handle.');
    const { role } = parse(v.strictObject({ role: v.picklist(ORGANIZATION_ROLES) }), { role: text(form, 'role') });
    const invitation = await createInvitation(c, author.actor, id, { artistId: artist.id, role });
    const link = new URL(`/invitations/${invitation.id}?token=${invitation.token}`, c.req.url).href;
    const input = await manageInput(c, author.actor, id);
    const frame = await frameFor(c, author.actor);
    return page(
      c,
      frame,
      input.organization.displayName,
      organizationManageBody(frame.locale, { ...input, invited: { name: artist.name, link } }),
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
    return seeOther(c, '/settings?notice=joined');
  });
}
