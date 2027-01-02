import { Hono } from 'hono';
import * as v from 'valibot';
import { currentActor, requireAccount, signInRequired, type AppContext, type AppEnv } from '../context.ts';
import { TEAM_ROLES } from '../db/schema.ts';
import { readJSONBody } from '../http/body.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem, problemResponse } from '../http/problem.ts';
import { publicRead } from '../http/public-read.ts';
import {
  artistPatchSchema,
  ensureArtist,
  loadPublicArtist,
  searchArtists,
  updateMyArtist,
} from '../publishers/artists.ts';
import {
  acceptInvitation,
  createInvitation,
  invitationAcceptSchema,
  invitationCreateSchema,
  listInvitations,
  revokeInvitation,
} from '../publishers/invitations.ts';
import {
  changeMemberRole,
  createTeam,
  listMembers,
  listMyPublishers,
  loadPublicTeam,
  teamCreateSchema,
  teamPatchSchema,
  removeMember,
  searchTeams,
  updateTeam,
} from '../publishers/teams.ts';
import { DEFAULT_PAGE_SIZE, parseSearchQuery } from '../publishers/publishers.ts';
import { mountDraftRoutes } from './v0-drafts.ts';
import { deliverOutbox, mountReleaseRoutes } from './v0-releases.ts';
import { mountCatalogRoutes } from '../catalogs/serve.ts';
import { mountAdminRoutes } from './v0-admin.ts';
import { mountPackageRoutes } from './v0-packages.ts';
import { mountCourseRoutes } from './v0-courses.ts';
import { mountTableRoutes } from './v0-tables.ts';
import { accountSummary, dashboardCORS } from '../summary.ts';

const memberPatchSchema = v.strictObject({ role: v.picklist(TEAM_ROLES) });

/** A path ID: Registry IDs are UUID v7, an Account's is its OIDC `sub` (at most 255 visible characters). */
export function uuidParam(c: AppContext, name: string): string {
  const value = c.req.param(name) ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) {
    throw new Problem(404, 'not-found', 'No such resource.');
  }
  return value;
}

function accountParam(c: AppContext): string {
  const value = c.req.param('accountId') ?? '';
  if (!/^[\x21-\x7e]{1,255}$/.test(value)) throw new Problem(404, 'not-found', 'No such member.');
  return value;
}

/** Private answers: they depend on who asks, so no shared cache keeps them. */
export function privateJSON(c: AppContext, body: unknown, status: 200 | 201 = 200): Response {
  c.header('cache-control', 'private, no-store');
  return c.json(body, status);
}

/**
 * Version 0 of the Registry API, the publisher part (docs/registry-spec.md section 7), mounted at `/v0`. Version 0 may
 * still change incompatibly; once stable it becomes `/v1`.
 */
export function createV0API() {
  const v0 = new Hono<AppEnv>();

  v0.get('/me/artist', async (c) => privateJSON(c, await ensureArtist(c, await requireAccount(c))));

  v0.patch('/me/artist', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await updateMyArtist(c, actor, await readJSONBody(c.req.raw, artistPatchSchema)));
  });

  // Read by the Dashboard's page from the browser (section 3.1): a refusal carries the CORS headers too, so it can tell
  // a signed-out Registry from one that does not answer.
  v0.get('/me/summary', async (c) => {
    const headers = { ...dashboardCORS(c), 'cache-control': 'private, no-store' };
    const actor = await currentActor(c);
    if (actor === null) {
      const response = problemResponse(signInRequired(c), c.get('requestId'));
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      return response;
    }
    return c.json(await accountSummary(c, actor.sub), 200, headers);
  });
  v0.get('/me/publishers', async (c) => privateJSON(c, await listMyPublishers(c, await requireAccount(c))));

  publicRead(v0, '/artists', async (c) => {
    const query = parseSearchQuery(c.req.query());
    return c.json(await searchArtists(c, query, query.limit ?? DEFAULT_PAGE_SIZE));
  });

  publicRead(v0, '/artists/:id', async (c) => c.json(await loadPublicArtist(c, uuidParam(c, 'id'))));

  publicRead(v0, '/teams', async (c) => {
    const query = parseSearchQuery(c.req.query());
    return c.json(await searchTeams(c, query, query.limit ?? DEFAULT_PAGE_SIZE));
  });

  v0.post('/teams', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, teamCreateSchema);
    return runIdempotent(c, actor, 'team.create', input, async () => ({
      status: 201,
      body: await createTeam(c, actor, input),
    }));
  });

  publicRead(v0, '/teams/:id', async (c) => c.json(await loadPublicTeam(c, uuidParam(c, 'id'))));

  v0.patch('/teams/:id', async (c) => {
    const actor = await requireAccount(c);
    const patch = await readJSONBody(c.req.raw, teamPatchSchema);
    const team = await updateTeam(c, actor, uuidParam(c, 'id'), patch);
    deliverOutbox(c);
    return privateJSON(c, team);
  });

  v0.get('/teams/:id/members', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listMembers(c, actor, uuidParam(c, 'id')) });
  });

  v0.patch('/teams/:id/members/:accountId', async (c) => {
    const actor = await requireAccount(c);
    const { role } = await readJSONBody(c.req.raw, memberPatchSchema);
    await changeMemberRole(c, actor, uuidParam(c, 'id'), accountParam(c), role);
    return c.body(null, 204);
  });

  v0.delete('/teams/:id/members/:accountId', async (c) => {
    const actor = await requireAccount(c);
    await removeMember(c, actor, uuidParam(c, 'id'), accountParam(c));
    return c.body(null, 204);
  });

  v0.get('/teams/:id/invitations', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listInvitations(c, actor, uuidParam(c, 'id')) });
  });

  v0.post('/teams/:id/invitations', async (c) => {
    const actor = await requireAccount(c);
    const teamId = uuidParam(c, 'id');
    const input = await readJSONBody(c.req.raw, invitationCreateSchema);
    return runIdempotent(c, actor, 'team.invitation.create', input, async () => {
      const invitation = await createInvitation(c, actor, teamId, input);
      // The token is shown once and only its hash is kept: a retry is answered without it, and inviting again
      // replaces the invitation with a new token.
      const { token: _token, ...shown } = invitation;
      return { status: 201, body: invitation, replayBody: shown };
    });
  });

  v0.delete('/teams/:id/invitations/:invitationId', async (c) => {
    const actor = await requireAccount(c);
    await revokeInvitation(c, actor, uuidParam(c, 'id'), uuidParam(c, 'invitationId'));
    return c.body(null, 204);
  });

  v0.post('/invitations/:id/accept', async (c) => {
    const actor = await requireAccount(c);
    const { token } = await readJSONBody(c.req.raw, invitationAcceptSchema);
    return privateJSON(c, await acceptInvitation(c, actor, uuidParam(c, 'id'), token));
  });

  mountDraftRoutes(v0);
  mountReleaseRoutes(v0);
  mountCatalogRoutes(v0);
  mountPackageRoutes(v0);
  mountCourseRoutes(v0);
  mountTableRoutes(v0);
  mountAdminRoutes(v0);

  return v0;
}
