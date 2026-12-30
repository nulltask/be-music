import type { Hono } from 'hono';
import { describeRoute, resolver } from 'hono-openapi';
import type { AppEnv } from '../app.ts';
import { loadPlayer } from '../pages/data.ts';
import { listDifficultyTables, loadTableProgress } from '../tables/progress.ts';
import { errorResponse, tableProgressResponse, tablesResponse, type Answer } from './schemas.ts';

const json = (description: string, schema: Parameters<typeof resolver>[0]) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

/**
 * The difficulty-table routes of the version 0 API (docs/scoreboard.md section 8): the tables the Scoreboard follows,
 * and a player's lamps per level of one under each ruleset.
 */
export function mountTableRoutes(v0: Hono<AppEnv>): void {
  v0.get(
    '/tables',
    describeRoute({
      tags: ['Difficulty tables'],
      summary: 'The difficulty tables',
      description: 'The BMS difficulty tables the Scoreboard follows, by name. Each is read from its site once a day.',
      responses: { 200: json('The tables.', tablesResponse) },
    }),
    async (c) => c.json({ tables: await listDifficultyTables(c.get('db')) } satisfies Answer<typeof tablesResponse>),
  );

  v0.get(
    '/players/:handle/tables/:tableId',
    describeRoute({
      tags: ['Difficulty tables'],
      summary: 'A player’s progress through a difficulty table',
      description:
        'Per level, how many of the table’s charts the player holds each clear lamp on, from their unassisted bests under each ruleset. `lamp` is the stored lamp rank. A chart no play has been submitted of counts as not played.',
      responses: {
        200: json('The progress.', tableProgressResponse),
        404: json('No such player or table.', errorResponse(['not-found'])),
      },
    }),
    async (c) => {
      const player = await loadPlayer(c.get('db'), c.req.param('handle'));
      if (player === undefined) return c.json({ error: 'not-found' }, 404);
      const progress = await loadTableProgress(c.get('db'), c.req.param('tableId'), player.userId);
      if (progress === undefined) return c.json({ error: 'not-found' }, 404);
      return c.json({ handle: player.handle, ...progress } satisfies Answer<typeof tableProgressResponse>);
    },
  );
}
