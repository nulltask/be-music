import type { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import type { AppEnv } from '../app.ts';
import {
  createEvent,
  deleteEvent,
  joinEvent,
  leaveEvent,
  listEventsOf,
  loadEvent,
  loadEventRelation,
} from '../events.ts';
import { errorResponse, eventBody, eventResponse, eventsResponse, type Answer } from './schemas.ts';

const json = (description: string, schema: Parameters<typeof resolver>[0]) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

const signInRequired = json('No session: sign in first (anonymously is enough).', errorResponse(['sign-in-required']));
const noEvent = json('No event has this id.', errorResponse(['not-found']));
const noStore = { 'cache-control': 'private, no-store' };

/**
 * The event routes of the version 0 API (docs/scoreboard.md section 9.1): rankings over a few charts and a period,
 * joined through their link. An event is listed nowhere; its id is the secret part of the link.
 */
export function mountEventRoutes(v0: Hono<AppEnv>, options: { now: () => number; newId: () => string }): void {
  const { now, newId } = options;

  const detail = async (db: AppEnv['Variables']['db'], eventId: string, userId: string | undefined) => {
    const found = await loadEvent(db, eventId);
    if (found === undefined) return undefined;
    const relation =
      userId === undefined ? { owner: false, joined: false } : await loadEventRelation(db, eventId, userId);
    return { ...found, isOwner: relation.owner, joined: relation.joined } satisfies Answer<typeof eventResponse>;
  };

  v0.get(
    '/me/events',
    describeRoute({
      tags: ['Events'],
      summary: 'My events',
      description: 'The events I own or have joined, the latest to end first.',
      responses: { 200: json('My events.', eventsResponse), 401: signInRequired },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      return c.json(
        { events: await listEventsOf(c.get('db'), userId) } satisfies Answer<typeof eventsResponse>,
        200,
        noStore,
      );
    },
  );

  v0.post(
    '/events',
    describeRoute({
      tags: ['Events'],
      summary: 'Create an event',
      description:
        'A ranking over one to ten charts and a period of up to 92 days, under one ruleset. The owner is entered. A guest account cannot own an event. Share `/events/{id}` to let others join.',
      responses: {
        201: json('The event.', eventResponse),
        400: json(
          'The event cannot be created as described. `detail` names a chart the Scoreboard has no play of.',
          errorResponse([
            'invalid-event-title',
            'invalid-event-description',
            'invalid-event-ruleset',
            'invalid-event-period',
            'invalid-event-charts',
          ]),
        ),
        401: signInRequired,
        403: json('A guest account cannot own an event.', errorResponse(['account-required'])),
        409: json('I own as many events as the limit allows.', errorResponse(['event-limit'])),
      },
      requestBody: { required: true, content: { 'application/json': { schema: resolver(eventBody) } } },
    }),
    validator('json', eventBody),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const created = await createEvent(c.get('db'), userId, c.req.valid('json'), { now: now(), newId });
      if (!created.ok) {
        const body = 'detail' in created && created.detail !== undefined ? { detail: created.detail } : {};
        return c.json({ error: created.error, ...body }, created.status);
      }
      return c.json((await detail(c.get('db'), created.id, userId))!, 201, noStore);
    },
  );

  v0.get(
    '/events/:id',
    describeRoute({
      tags: ['Events'],
      summary: 'An event and its ranking',
      description:
        'For each player who joined: their best EX score on each chart among the unassisted plays accepted in the period, under the event’s ruleset, and the sum. `isOwner` and `joined` describe the caller.',
      responses: { 200: json('The event.', eventResponse), 404: noEvent },
    }),
    async (c) => {
      const found = await detail(c.get('db'), c.req.param('id'), c.get('userId'));
      if (found === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json(found, 200, noStore);
    },
  );

  v0.delete(
    '/events/:id',
    describeRoute({
      tags: ['Events'],
      summary: 'Delete my event',
      description: 'Only its owner can. The plays stay.',
      responses: { 204: { description: 'Deleted.' }, 401: signInRequired, 404: noEvent },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      if (!(await deleteEvent(c.get('db'), c.req.param('id'), userId))) return c.json({ error: 'not-found' }, 404);
      return c.body(null, 204);
    },
  );

  v0.put(
    '/events/:id/entry',
    describeRoute({
      tags: ['Events'],
      summary: 'Join an event',
      description:
        'Any account can, a guest one included, until the event ends. Plays made in the period before joining count too.',
      responses: {
        200: json('I had joined already.', eventResponse),
        201: json('I joined.', eventResponse),
        401: signInRequired,
        404: noEvent,
        409: json('The event has ended, or it is full.', errorResponse(['event-closed', 'event-full'])),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const result = await joinEvent(c.get('db'), c.req.param('id'), userId, now());
      if (!result.ok) return c.json({ error: result.error }, result.status);
      return c.json((await detail(c.get('db'), c.req.param('id'), userId))!, result.created ? 201 : 200, noStore);
    },
  );

  v0.delete(
    '/events/:id/entry',
    describeRoute({
      tags: ['Events'],
      summary: 'Leave an event',
      description: 'The event stops ranking me. My plays stay.',
      responses: { 204: { description: 'Left, or never joined.' }, 401: signInRequired },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      await leaveEvent(c.get('db'), c.req.param('id'), userId);
      return c.body(null, 204);
    },
  );
}
