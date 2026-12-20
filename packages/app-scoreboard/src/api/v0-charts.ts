import type { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import { bindingFingerprints } from '@be-music/registry-schema';
import type { AppEnv } from '../app.ts';
import { registryChartEntries } from '../registry.ts';
import { limitListReads, rateLimited } from './list-limit.ts';
import { chartOffersBody, chartOffersResponse } from './schemas.ts';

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
}
