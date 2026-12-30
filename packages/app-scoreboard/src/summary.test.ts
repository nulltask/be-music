import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import { score } from './db/schema.ts';
import type { Env } from './env.ts';
import { dashboardCORS, loadPlayerSummary, SUMMARY_WEEK_MS } from './summary.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
} from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 11, 1);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

/** One play of the chart told apart by `lane`; `hits` tells two plays of one chart apart. */
async function submitPlay(cookie: string, lane: string, hits = 3) {
  const chart = makeChart(['#00111:01', `#002${lane}:0101`]);
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'be-music-client': 'be-music-web/0.5.0 (engine 0.8.0; build test)',
      cookie,
    },
    body: submissionBody(makeReplay(chart, { noteCount: 3, hits }), chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { scoreId: string }).scoreId;
}

async function userIdOf(cookie: string): Promise<string> {
  const session = await fetchApp('/api/auth/get-session', { headers: { cookie } });
  return ((await session.json()) as { user: { id: string } }).user.id;
}

describe('loadPlayerSummary', () => {
  test("counts the player's plays, this week's and the charts, leaving hidden plays out", async () => {
    const cookie = await signInAnonymously(fetchApp);
    const userId = await userIdOf(cookie);
    const db = openDatabase(env.DB);
    const empty = await loadPlayerSummary(db, { userId, accountId: 'sub-1', now: clock });
    expect(empty).toMatchObject({ accountId: 'sub-1', plays: 0, charts: 0, playsThisWeek: 0, lastPlayedAt: null });

    const first = await submitPlay(cookie, '11');
    await submitPlay(cookie, '11', 2);
    await submitPlay(cookie, '12');
    const hidden = await submitPlay(cookie, '13');
    await db.update(score).set({ hidden: true }).where(eq(score.id, hidden));
    // The first play falls out of the week.
    const now = clock;
    await db
      .update(score)
      .set({ createdAt: new Date(now - SUMMARY_WEEK_MS - 1) })
      .where(eq(score.id, first));

    const summary = await loadPlayerSummary(db, { userId, accountId: 'sub-1', now });
    expect(summary).toMatchObject({ plays: 3, charts: 2, playsThisWeek: 2, courseRuns: 0 });
    expect(summary?.handle).toMatch(/^[a-z]+_[a-z]+_\d{4}$/);
    expect(summary?.lastPlayedAt).toBeGreaterThan(now - SUMMARY_WEEK_MS);
    expect(await loadPlayerSummary(db, { userId: 'nobody', accountId: 'sub-1', now })).toBeUndefined();
  });
});

describe('GET /api/v0/me/summary', () => {
  test('needs an Accounts session and answers no-store', async () => {
    // A local Better Auth session has no Accounts `sub` to name the summary by.
    const cookie = await signInAnonymously(fetchApp);
    const response = await fetchApp('/api/v0/me/summary', { headers: { cookie } });
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('dashboardCORS', () => {
  test("allows only the Accounts issuer's origin, with credentials", () => {
    const issuer = 'https://be-music.app/api/auth';
    expect(dashboardCORS('https://be-music.app', issuer)).toEqual({
      'access-control-allow-origin': 'https://be-music.app',
      'access-control-allow-credentials': 'true',
      vary: 'origin',
    });
    expect(dashboardCORS('https://evil.example', issuer)).toEqual({ vary: 'origin' });
    expect(dashboardCORS(undefined, issuer)).toEqual({ vary: 'origin' });
    expect(dashboardCORS('https://be-music.app', undefined)).toEqual({ vary: 'origin' });
    expect(dashboardCORS('https://be-music.app', 'not a URL')).toEqual({ vary: 'origin' });
  });
});
