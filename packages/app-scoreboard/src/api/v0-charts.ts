import type { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import { bindingFingerprints } from '@be-music/registry-schema';
import type { AppEnv } from '../app.ts';
import { loadChartSummaries } from '../chart-summaries.ts';
import { listNearCharts, NEAR_CLEAR_PERCENT, NEAR_RANK_PERCENT } from '../near.ts';
import { listOpponents } from '../opponents.ts';
import { registryChartEntries } from '../registry.ts';
import { decodeChartCursor } from '../rival-charts.ts';
import { limitListReads, rateLimited } from './list-limit.ts';
import {
  chartOffersBody,
  chartOffersResponse,
  chartPageQuery,
  chartSummariesBody,
  chartSummariesResponse,
  errorResponse,
  nearChartsResponse,
  opponentsQuery,
  opponentsResponse,
  type Answer,
} from './schemas.ts';

/** The routes of the version 0 API that tell of charts for the web player's select screen. */
export function mountChartRoutes(v0: Hono<AppEnv>): void {
  v0.post(
    '/charts/offers',
    describeRoute({
      tags: ['Charts'],
      summary: 'Where the Be-Music Registry delivers charts',
      description:
        'Reads only: it is a POST because the fingerprints do not fit in a URL. The Scoreboard asks the Registry over a service binding, so a player needs no cross-origin request to it.',
      responses: {
        200: {
          description: 'What the Registry delivers of the charts asked for.',
          content: { 'application/json': { schema: resolver(chartOffersResponse) } },
        },
        429: rateLimited,
      },
    }),
    validator('json', chartOffersBody),
    async (c) => {
      const limited = await limitListReads(c, c.get('userId') ?? c.req.header('cf-connecting-ip') ?? 'unknown');
      if (limited !== undefined) return limited;
      const { available, entries } = await registryChartEntries(
        c.env,
        bindingFingerprints(c.req.valid('json').chartFingerprints),
      );
      return c.json({ available, offers: entries } satisfies Answer<typeof chartOffersResponse>, 200, {
        'cache-control': 'private, no-store',
      });
    },
  );

  v0.post(
    '/charts/summaries',
    describeRoute({
      tags: ['Charts'],
      summary: 'What the Scoreboard says of many charts',
      description:
        'How many players have a record on each chart, how many cleared it, and, signed in, my rank and my rivals’ bests: unassisted records under one ruleset. Reads only: it is a POST because the fingerprints do not fit in a URL.',
      responses: {
        200: {
          description: 'The summaries.',
          content: { 'application/json': { schema: resolver(chartSummariesResponse) } },
        },
        429: rateLimited,
      },
    }),
    validator('json', chartSummariesBody),
    async (c) => {
      const userId = c.get('userId');
      const limited = await limitListReads(c, userId ?? c.req.header('cf-connecting-ip') ?? 'unknown');
      if (limited !== undefined) return limited;
      const charts = await loadChartSummaries(c.get('db'), {
        ...c.req.valid('json'),
        ...(userId === undefined ? {} : { userId }),
      });
      return c.json({ charts } satisfies Answer<typeof chartSummariesResponse>, 200, {
        'cache-control': 'private, no-store',
      });
    },
  );

  v0.get(
    '/me/near',
    describeRoute({
      tags: ['Charts'],
      summary: 'Charts on which I am just short of a goal',
      description: `Where a failed play of mine ended within ${NEAR_CLEAR_PERCENT} points of gauge of a clear, or the place above mine is within ${NEAR_RANK_PERCENT}% of the maximum EX score. Each chart once, the nearest first. From my unassisted plays under one ruleset. A place is told only on a public chart.`,
      responses: {
        200: {
          description: 'A page of charts.',
          content: { 'application/json': { schema: resolver(nearChartsResponse) } },
        },
        400: {
          description: 'The query is invalid.',
          content: { 'application/json': { schema: resolver(errorResponse(['invalid-cursor'])) } },
        },
        401: {
          description: 'No session: sign in first (anonymously is enough).',
          content: { 'application/json': { schema: resolver(errorResponse(['sign-in-required'])) } },
        },
        429: rateLimited,
      },
    }),
    validator('query', chartPageQuery),
    async (c) => {
      const noStore = { 'cache-control': 'private, no-store' };
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401, noStore);
      const limited = await limitListReads(c, userId);
      if (limited !== undefined) return limited;
      const { ruleset, cursor, limit } = c.req.valid('query');
      const after = cursor === undefined ? undefined : decodeChartCursor(cursor);
      if (cursor !== undefined && after === undefined) return c.json({ error: 'invalid-cursor' }, 400, noStore);
      const page = await listNearCharts(c.get('db'), userId, {
        ruleset,
        limit,
        ...(after === undefined ? {} : { after }),
      });
      return c.json(page satisfies Answer<typeof nearChartsResponse>, 200, noStore);
    },
  );

  v0.get(
    '/charts/:chartFingerprint/opponents',
    describeRoute({
      tags: ['Charts'],
      summary: 'Who I can race on a chart',
      description:
        'My rivals whose unassisted best under the ruleset has a public replay, and the player on the place above mine when theirs is public too; the best EX score first. The place above is told only on a public chart.',
      responses: {
        200: {
          description: 'The players, none when there is nobody to race.',
          content: { 'application/json': { schema: resolver(opponentsResponse) } },
        },
        401: {
          description: 'No session: sign in first (anonymously is enough).',
          content: { 'application/json': { schema: resolver(errorResponse(['sign-in-required'])) } },
        },
        429: rateLimited,
      },
    }),
    validator('query', opponentsQuery),
    async (c) => {
      const noStore = { 'cache-control': 'private, no-store' };
      const userId = c.get('userId');
      if (userId === undefined) return c.json({ error: 'sign-in-required' }, 401, noStore);
      const limited = await limitListReads(c, userId);
      if (limited !== undefined) return limited;
      const opponents = await listOpponents(c.get('db'), userId, {
        chartFingerprint: c.req.param('chartFingerprint'),
        ruleset: c.req.valid('query').ruleset,
      });
      return c.json({ opponents } satisfies Answer<typeof opponentsResponse>, 200, noStore);
    },
  );
}
