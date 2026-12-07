import { Hono } from 'hono';
import * as v from 'valibot';
import { currentActor, requireAccount, type AppContext, type AppEnv } from '../context.ts';
import { ORGANIZATION_ROLES } from '../db/schema.ts';
import { readJSONBody } from '../http/body.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem, problemResponse } from '../http/problem.ts';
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
} from '../publishers/invitations.ts';
import {
  changeMemberRole,
  createOrganization,
  listMembers,
  listMyPublishers,
  loadPublicOrganization,
  organizationCreateSchema,
  organizationPatchSchema,
  removeMember,
  searchOrganizations,
  updateOrganization,
} from '../publishers/organizations.ts';
import { DEFAULT_PAGE_SIZE, parseSearchQuery } from '../publishers/publishers.ts';
import { mountDraftRoutes } from './v1-drafts.ts';
import { mountReleaseRoutes } from './v1-releases.ts';
import { mountCatalogRoutes } from '../catalogs/serve.ts';
import { mountAdminRoutes } from './v1-admin.ts';
import { mountCompilationRoutes } from './v1-compilations.ts';
import { mountCourseRoutes } from './v1-courses.ts';
import { mountTableRoutes } from './v1-tables.ts';
import { accountSummary, dashboardCORS } from '../summary.ts';

const memberPatchSchema = v.strictObject({ role: v.picklist(ORGANIZATION_ROLES) });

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

/** Version 1 of the Registry API, the publisher part (docs/registry-spec.md section 7), mounted at `/v1`. */
export function createV1API() {
  const v1 = new Hono<AppEnv>();

  v1.get('/me/artist', async (c) => privateJSON(c, await ensureArtist(c, await requireAccount(c))));

  v1.patch('/me/artist', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, await updateMyArtist(c, actor, await readJSONBody(c.req.raw, artistPatchSchema)));
  });

  // Read by the Dashboard's page from the browser (section 3.1): a 401 carries the CORS headers too, so it can tell a
  // signed-out Registry from one that does not answer.
  v1.get('/me/summary', async (c) => {
    const headers = { ...dashboardCORS(c), 'cache-control': 'private, no-store' };
    const actor = await currentActor(c);
    if (actor === null) {
      const response = problemResponse(
        new Problem(401, 'sign-in-required', 'Sign in to the Registry first.'),
        c.get('requestId'),
      );
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      return response;
    }
    return c.json(await accountSummary(c, actor.sub), 200, headers);
  });
  v1.get('/me/publishers', async (c) => privateJSON(c, await listMyPublishers(c, await requireAccount(c))));

  v1.get('/artists', async (c) => {
    const query = parseSearchQuery(c.req.query());
    return c.json(await searchArtists(c, query, query.limit ?? DEFAULT_PAGE_SIZE));
  });

  v1.get('/artists/:id', async (c) => c.json(await loadPublicArtist(c, uuidParam(c, 'id'))));

  v1.get('/organizations', async (c) => {
    const query = parseSearchQuery(c.req.query());
    return c.json(await searchOrganizations(c, query, query.limit ?? DEFAULT_PAGE_SIZE));
  });

  v1.post('/organizations', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, organizationCreateSchema);
    return runIdempotent(c, actor, 'organization.create', input, async () => ({
      status: 201,
      body: await createOrganization(c, actor, input),
    }));
  });

  v1.get('/organizations/:id', async (c) => c.json(await loadPublicOrganization(c, uuidParam(c, 'id'))));

  v1.patch('/organizations/:id', async (c) => {
    const actor = await requireAccount(c);
    const patch = await readJSONBody(c.req.raw, organizationPatchSchema);
    return privateJSON(c, await updateOrganization(c, actor, uuidParam(c, 'id'), patch));
  });

  v1.get('/organizations/:id/members', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listMembers(c, actor, uuidParam(c, 'id')) });
  });

  v1.patch('/organizations/:id/members/:accountId', async (c) => {
    const actor = await requireAccount(c);
    const { role } = await readJSONBody(c.req.raw, memberPatchSchema);
    await changeMemberRole(c, actor, uuidParam(c, 'id'), accountParam(c), role);
    return c.body(null, 204);
  });

  v1.delete('/organizations/:id/members/:accountId', async (c) => {
    const actor = await requireAccount(c);
    await removeMember(c, actor, uuidParam(c, 'id'), accountParam(c));
    return c.body(null, 204);
  });

  v1.get('/organizations/:id/invitations', async (c) => {
    const actor = await requireAccount(c);
    return privateJSON(c, { items: await listInvitations(c, actor, uuidParam(c, 'id')) });
  });

  v1.post('/organizations/:id/invitations', async (c) => {
    const actor = await requireAccount(c);
    const organizationId = uuidParam(c, 'id');
    const input = await readJSONBody(c.req.raw, invitationCreateSchema);
    return runIdempotent(c, actor, 'organization.invitation.create', input, async () => {
      const invitation = await createInvitation(c, actor, organizationId, input);
      // The token is shown once and only its hash is kept: a retry is answered without it, and inviting again
      // replaces the invitation with a new token.
      const { token: _token, ...shown } = invitation;
      return { status: 201, body: invitation, replayBody: shown };
    });
  });

  v1.post('/invitations/:id/accept', async (c) => {
    const actor = await requireAccount(c);
    const { token } = await readJSONBody(c.req.raw, invitationAcceptSchema);
    return privateJSON(c, await acceptInvitation(c, actor, uuidParam(c, 'id'), token));
  });

  mountDraftRoutes(v1);
  mountReleaseRoutes(v1);
  mountCatalogRoutes(v1);
  mountCompilationRoutes(v1);
  mountCourseRoutes(v1);
  mountTableRoutes(v1);
  mountAdminRoutes(v1);

  return v1;
}
