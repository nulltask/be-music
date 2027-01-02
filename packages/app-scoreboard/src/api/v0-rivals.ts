import type { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import type { AppEnv } from '../app.ts';
import { tellRivalAdded } from '../notifications.ts';
import {
  addRival,
  blockPlayer,
  listBlocks,
  listRivals,
  loadAllowRivals,
  removeRival,
  resolveRivalLimit,
  setAllowRivals,
  setRivalOrder,
  unblockPlayer,
} from '../rivals.ts';
import { decodeChartCursor, listRivalCharts } from '../rival-charts.ts';
import { listOvertaken, OVERTAKEN_DAYS } from '../overtaken.ts';
import { limitListReads, rateLimited } from './list-limit.ts';
import {
  blocksResponse,
  chartPageQuery,
  chartPageResponse,
  errorResponse,
  rivalChartsQuery,
  rivalSettingsBody,
  rivalsResponse,
  type Answer,
} from './schemas.ts';

const json = (description: string, schema: Parameters<typeof resolver>[0]) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

const signInRequired = json('No session: sign in first (anonymously is enough).', errorResponse(['sign-in-required']));
const noPlayer = json('No player has this handle.', errorResponse(['not-found']));
const noStore = { 'cache-control': 'private, no-store' };
/** A player's rivals with the rival limit and whether others may add them, as the rival routes answer. */
const rivalsOf = async (
  c: { get: (key: 'db') => AppEnv['Variables']['db']; env: AppEnv['Bindings'] },
  userId: string,
) => {
  const [rivals, allowRivals] = await Promise.all([
    listRivals(c.get('db'), userId),
    loadAllowRivals(c.get('db'), userId),
  ]);
  return { rivals, limit: resolveRivalLimit(c.env.RIVAL_LIMIT), allowRivals } satisfies Answer<typeof rivalsResponse>;
};

/**
 * The rival routes of the version 0 API (docs/scoreboard.md section 9): a player's rivals, the setting that lets
 * others add them, and their blocks. Following is one way and needs no approval; the rival is told of it once (src/notifications.ts).
 */
export function mountRivalRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  mountRivalListRoutes(v0, { now });
  mountRivalComparisonRoutes(v0, { now });
  mountBlockRoutes(v0, { now });
}

/** Mounts my rivals: reading them, their settings and order, adding and removing one. */
function mountRivalListRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  v0.get(
    '/me/rivals',
    describeRoute({
      tags: ['Rivals'],
      summary: 'My rivals',
      description:
        'The players I follow as rivals, in my order, with the limit and whether others may add me. A new rival goes last.',
      responses: { 200: json('My rivals.', rivalsResponse), 401: signInRequired },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      return c.json(await rivalsOf(c, userId), 200, noStore);
    },
  );

  v0.patch(
    '/me/rivals',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Change my rival settings: who may add me, and the order of my rivals',
      description:
        'Turning `allowRivals` off also removes me from the rivals of every player who had added me. `order` lists every rival once, in the order I want them.',
      responses: {
        200: json('My rivals and the setting after the change.', rivalsResponse),
        400: json('`order` names a player who is not my rival, or one twice.', errorResponse(['invalid-rival-order'])),
        401: signInRequired,
        409: json('`order` leaves out one of my rivals: read them again.', errorResponse(['rival-order-stale'])),
      },
      requestBody: { required: true, content: { 'application/json': { schema: resolver(rivalSettingsBody) } } },
    }),
    validator('json', rivalSettingsBody),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const { allowRivals, order } = c.req.valid('json');
      if (order !== undefined) {
        const result = await setRivalOrder(c.get('db'), userId, order);
        if (!result.ok) return c.json({ error: result.error }, result.status);
      }
      if (allowRivals !== undefined) await setAllowRivals(c.get('db'), userId, allowRivals);
      return c.json(await rivalsOf(c, userId), 200, noStore);
    },
  );

  v0.put(
    '/me/rivals/:handle',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Add a rival',
      description:
        'One way, without approval; the player gets a notification. A player who does not allow rivals and one who blocks me answer alike.',
      responses: {
        200: json('The player was my rival already.', rivalsResponse),
        201: json('The player is now my rival.', rivalsResponse),
        400: json('The handle is my own.', errorResponse(['cannot-rival-yourself'])),
        401: signInRequired,
        403: json('The player cannot be added as a rival.', errorResponse(['rivals-not-allowed'])),
        404: noPlayer,
        409: json('I have as many rivals as the limit allows.', errorResponse(['rival-limit'])),
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const result = await addRival(c.get('db'), userId, c.req.param('handle'), {
        limit: resolveRivalLimit(c.env.RIVAL_LIMIT),
        now: now(),
      });
      if (!result.ok) return c.json({ error: result.error }, result.status);
      if (result.created) await tellRivalAdded(c.env.DB, userId, c.req.param('handle'), now());
      return c.json(await rivalsOf(c, userId), result.created ? 201 : 200, noStore);
    },
  );

  v0.delete(
    '/me/rivals/:handle',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Remove a rival',
      responses: { 204: { description: 'The player is not my rival (any more).' }, 401: signInRequired, 404: noPlayer },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const found = await removeRival(c.get('db'), userId, c.req.param('handle'));
      return found ? c.body(null, 204) : c.json({ error: 'not-found' }, 404);
    },
  );
}

/** Mounts the chart lists that compare me with my rivals: one rival's charts and where a rival passed me. */
function mountRivalComparisonRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  v0.get(
    '/me/rivals/:handle/charts',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Charts compared with one of my rivals',
      description:
        'From the unassisted bests of both under one ruleset. A chart that is not public yet is listed only when I have played it.',
      responses: {
        200: json('A page of charts.', chartPageResponse),
        400: json('The query is invalid.', errorResponse(['invalid-cursor'])),
        401: signInRequired,
        404: json('No rival of mine has this handle.', errorResponse(['not-found'])),
        429: rateLimited,
      },
    }),
    validator('query', rivalChartsQuery),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401, noStore);
      const limited = await limitListReads(c, userId);
      if (limited !== undefined) return limited;
      const { view, ruleset, cursor, limit } = c.req.valid('query');
      const after = cursor === undefined ? undefined : decodeChartCursor(cursor);
      if (cursor !== undefined && after === undefined) return c.json({ error: 'invalid-cursor' }, 400, noStore);
      const page = await listRivalCharts(c.get('db'), userId, c.req.param('handle'), {
        view,
        ruleset,
        limit,
        ...(after === undefined ? {} : { after }),
      });
      return page === undefined
        ? c.json({ error: 'not-found' }, 404, noStore)
        : c.json(page satisfies Answer<typeof chartPageResponse>, 200, noStore);
    },
  );

  v0.get(
    '/me/overtaken',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Charts on which a rival passed me',
      description: `Where a rival leads me now and first beat my present best after I set it, in the last ${OVERTAKEN_DAYS} days. Each chart once, the latest first, with the best of the rivals who passed me. From unassisted bests under one ruleset.`,
      responses: {
        200: json('A page of charts.', chartPageResponse),
        400: json('The query is invalid.', errorResponse(['invalid-cursor'])),
        401: signInRequired,
        429: rateLimited,
      },
    }),
    validator('query', chartPageQuery),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401, noStore);
      const limited = await limitListReads(c, userId);
      if (limited !== undefined) return limited;
      const { ruleset, cursor, limit } = c.req.valid('query');
      const after = cursor === undefined ? undefined : decodeChartCursor(cursor);
      if (cursor !== undefined && after === undefined) return c.json({ error: 'invalid-cursor' }, 400, noStore);
      const page = await listOvertaken(c.get('db'), userId, {
        ruleset,
        limit,
        now: now(),
        ...(after === undefined ? {} : { after }),
      });
      return c.json(page satisfies Answer<typeof chartPageResponse>, 200, noStore);
    },
  );
}

/** Mounts the players I block: listing, blocking and lifting a block. */
function mountBlockRoutes(v0: Hono<AppEnv>, options: { now: () => number }): void {
  const { now } = options;

  v0.get(
    '/me/blocks',
    describeRoute({
      tags: ['Rivals'],
      summary: 'The players I block',
      responses: { 200: json('My blocks, oldest first.', blocksResponse), 401: signInRequired },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      return c.json(
        { blocks: await listBlocks(c.get('db'), userId) } satisfies Answer<typeof blocksResponse>,
        200,
        noStore,
      );
    },
  );

  v0.put(
    '/me/blocks/:handle',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Block a player',
      description: 'The player loses me as a rival and cannot add me again. They are not told.',
      responses: {
        200: json('The player was blocked already.', blocksResponse),
        201: json('The player is now blocked.', blocksResponse),
        400: json('The handle is my own.', errorResponse(['cannot-block-yourself'])),
        401: signInRequired,
        404: noPlayer,
      },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const result = await blockPlayer(c.get('db'), userId, c.req.param('handle'), now());
      if (!result.ok) return c.json({ error: result.error }, result.status);
      return c.json(
        { blocks: await listBlocks(c.get('db'), userId) } satisfies Answer<typeof blocksResponse>,
        result.created ? 201 : 200,
        noStore,
      );
    },
  );

  v0.delete(
    '/me/blocks/:handle',
    describeRoute({
      tags: ['Rivals'],
      summary: 'Lift a block',
      responses: { 204: { description: 'The player is not blocked (any more).' }, 401: signInRequired, 404: noPlayer },
    }),
    async (c) => {
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401);
      const found = await unblockPlayer(c.get('db'), userId, c.req.param('handle'));
      return found ? c.body(null, 204) : c.json({ error: 'not-found' }, 404);
    },
  );
}
