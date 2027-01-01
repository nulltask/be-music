import { Hono } from 'hono';
import { describeRoute, openAPIRouteHandler, resolver, validator } from 'hono-openapi';
import * as v from 'valibot';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import type { AppEnv } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import { loadReplayStats } from '../replay-stats.ts';
import { loadRanking } from '../ranking.ts';
import { chartHref, scoreHref } from '../pages/components/basics.ts';
import { loadChart } from '../pages/data.ts';
import { chartTitle, RULESET_LABELS } from '../pages/format.ts';
import { messagesFor } from '../pages/i18n/index.ts';
import { STYLESHEET_PATH } from '../pages/layout.ts';
import { RULESET_IDS, isRuleset, type RulesetId } from '../rulesets.ts';

const query = v.object({ ruleset: v.optional(v.picklist(RULESET_IDS), 'lr2') });
const response = v.object({
  chartFingerprint: v.string(),
  title: v.string(),
  ruleset: v.picklist(RULESET_IDS),
  players: v.number(),
  entries: v.array(
    v.object({
      rank: v.number(),
      handle: v.string(),
      displayName: v.string(),
      exScore: v.number(),
      scoreId: v.string(),
    }),
  ),
  statistics: v.nullable(
    v.object({
      ruleset: v.picklist(RULESET_IDS),
      plays: v.number(),
      players: v.number(),
      clears: v.number(),
      fast: v.number(),
      slow: v.number(),
      failures: v.array(v.number()),
    }),
  ),
});

async function publicChart(db: Database, chartFingerprint: string, ruleset: RulesetId) {
  const chart = await loadChart(db, chartFingerprint);
  if (chart?.status !== 'listed') return;
  const [ranking, stats] = await Promise.all([
    loadRanking(
      db,
      {
        chartFingerprint,
        ruleset,
        assisted: false,
        includeAnonymous: false,
        playedHereOnly: false,
        viewerId: undefined,
      },
      { offset: 0, limit: 10 },
    ),
    loadReplayStats(db, [chartFingerprint]),
  ]);
  return {
    chartFingerprint,
    title: chartTitle(chart.title, chartFingerprint),
    ruleset,
    players: ranking.players,
    entries: ranking.entries.map(({ rank, handle, displayName, exScore, exScoreId }) => ({
      rank,
      handle,
      displayName,
      exScore,
      scoreId: exScoreId,
    })),
    statistics: stats.get(chartFingerprint)?.find((row) => row.ruleset === ruleset) ?? null,
  } satisfies v.InferOutput<typeof response>;
}

/**
 * Where the public chart API is mounted: apart from the Scoreboard API (`/api/v0`), whose sessions it never reads. Version 0
 * is unstable and may change without the number moving (docs/versioning.md).
 */
export const PUBLIC_API_PATH = '/api/public/v0';

/** Isolated from viewer and session middleware. No cookies, private filters or user-specific responses. */
export function mountPublicReads(app: Hono<AppEnv>) {
  const api = new Hono<AppEnv>();
  api.use('*', async (c, next) => {
    c.header('access-control-allow-origin', '*');
    c.header('cache-control', 'no-store');
    await next();
  });
  api.get(
    '/openapi.json',
    openAPIRouteHandler(api, {
      documentation: {
        openapi: '3.1.0',
        info: { version: '0', title: 'Be-Music Scoreboard public charts' },
        servers: [{ url: PUBLIC_API_PATH }],
      },
      exclude: ['/openapi.json'],
    }),
  );
  api.get(
    '/charts/:chartFingerprint',
    describeRoute({
      summary: 'Top ten unassisted players and replay statistics',
      description:
        'Listed charts only. Guests count in statistics only. Failures are first survival gauge failures by chart-time decile.',
      responses: {
        200: { description: 'Chart', content: { 'application/json': { schema: resolver(response) } } },
        400: { description: 'Invalid ruleset' },
        404: { description: 'No listed chart' },
      },
    }),
    validator('query', query),
    async (c) => {
      const result = await publicChart(
        openDatabase(c.env.DB),
        c.req.param('chartFingerprint'),
        c.req.valid('query').ruleset,
      );
      return result ? c.json(result) : c.json({ error: 'not-found' }, 404);
    },
  );
  app.route(PUBLIC_API_PATH, api);
  app.get('/embed/charts/:chartFingerprint', async (c) => {
    const ruleset = c.req.query('ruleset') ?? 'lr2';
    if (!isRuleset(ruleset)) return c.body(null, 400);
    const lang = c.req.query('lang') === 'ja' ? 'ja' : 'en';
    const t = messagesFor(lang).widget;
    const result = await publicChart(openDatabase(c.env.DB), c.req.param('chartFingerprint'), ruleset);
    if (!result) return c.body(null, 404);
    c.header('cache-control', 'no-store');
    c.header(
      'content-security-policy',
      "default-src 'none'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'",
    );
    c.header('x-robots-tag', 'noindex');
    return c.html(
      '<!doctype html>' +
        renderHTML(
          html`<html lang=${lang}>
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width" />
              <title>${result.title}</title>
              <link rel="stylesheet" href=${STYLESHEET_PATH} />
            </head>
            <body class="bg-background text-foreground p-4 text-sm">
              <h1 class="font-semibold">
                <a target="_blank" rel="noopener noreferrer" href=${chartHref(result.chartFingerprint)}
                  >${result.title}</a
                >
              </h1>
              <p class="text-muted-foreground">Be-Music Scoreboard · ${RULESET_LABELS[ruleset]}</p>
              ${
                result.entries.length === 0
                  ? html`<p>${t.empty}</p>`
                  : html`<ol class="divide-y tabular-nums">
                      ${result.entries.map(
                        (entry) =>
                          html`<li>
                            <a
                              class="flex gap-2 py-2"
                              target="_blank"
                              rel="noopener noreferrer"
                              href=${scoreHref(entry.scoreId)}
                              ><span>#${entry.rank}</span
                              ><span class="min-w-0 flex-1 truncate">${entry.displayName}</span
                              ><strong>${entry.exScore} EX</strong></a
                            >
                          </li>`,
                      )}
                    </ol>`
              }
            </body>
          </html>`,
        ),
    );
  });
}
