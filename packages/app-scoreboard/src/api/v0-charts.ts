import type { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import { bindingFingerprints } from '@be-music/registry-schema';
import type { AppEnv } from '../app.ts';
import { loadChartSummaries } from '../chart-summaries.ts';
import { registryChartEntries } from '../registry.ts';
import { limitListReads, rateLimited } from './list-limit.ts';
import { chartOffersBody, chartOffersResponse, chartSummariesBody, chartSummariesResponse } from './schemas.ts';

/** The routes of the version 0 API that take many charts at once, for the web player's select screen. */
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
      return c.json({ available, offers: entries }, 200, { 'cache-control': 'private, no-store' });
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
      return c.json({ charts }, 200, { 'cache-control': 'private, no-store' });
    },
  );
}
