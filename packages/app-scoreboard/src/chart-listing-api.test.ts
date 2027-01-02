import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { claimAccount } from './accounts.ts';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import { chart, scoreReport } from './db/schema.ts';
import type { Env } from './env.ts';
import { holdPlay } from './moderation/plays.ts';
import { interceptCalls } from './test-support/database.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';

// A chart is listed once two players who are not guests have a best on it, whichever change gave the second one theirs.

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ now: () => Date.UTC(2026, 11, 31), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit, bindings: Env = env): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, bindings));

const charts = ['12', '13', '14'].map((lane) =>
  makeChart([`#001${lane}:01010101`, `#002${lane}:01010101`, `#003${lane}:0101`]),
);

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(() => dispose());

interface Player {
  cookie: string;
  userId: string;
}

/** A player who is not a guest. */
async function signUp(): Promise<Player> {
  const cookie = await signInAnonymously(fetchApp);
  const session = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
    user: { id: string };
  };
  await claimAccount(openDatabase(env.DB), session.user.id);
  return { cookie, userId: session.user.id };
}

const submit = ({ cookie }: Player, played: TestChart, hits: number, bindings: Env = env): Promise<Response> =>
  fetchApp(
    '/api/v0/scores',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
      body: submissionBody(makeReplay(played, { noteCount: 10, hits }), played.playDocument, played.chartDocument),
    },
    bindings,
  );

async function setHidden({ cookie }: Player, id: string, hidden: boolean): Promise<void> {
  const response = await fetchApp(`/api/v0/scores/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
    body: JSON.stringify({ hidden }),
  });
  expect(response.status).toBe(200);
}

const statusOf = async ({ chartFingerprint }: TestChart) =>
  (await openDatabase(env.DB).query.chart.findFirst({ where: eq(chart.chartFingerprint, chartFingerprint) }))?.status;

const scoreIdOf = async (response: Response): Promise<string> => {
  expect(response.status).toBe(201);
  return ((await response.json()) as { scoreId: string }).scoreId;
};

test('a play shown again lists its chart', async () => {
  const [played] = charts as [TestChart];
  const [alice, bob] = [await signUp(), await signUp()];
  const id = await scoreIdOf(await submit(alice, played, 5));
  await setHidden(alice, id, true);
  await scoreIdOf(await submit(bob, played, 7));
  // Alice's play is hidden, so Bob alone has played the chart.
  expect(await statusOf(played)).toBe('provisional');

  await setHidden(alice, id, false);
  expect(await statusOf(played)).toBe('listed');
  const ranking = `/api/v0/charts/${encodeURIComponent(played.chartFingerprint)}/scoreboard?ruleset=lr2`;
  expect(await (await fetchApp(ranking)).json()).toMatchObject({ players: 2 });

  // A listed chart stays listed.
  await setHidden(alice, id, true);
  expect(await statusOf(played)).toBe('listed');
});

test('a play a moderator held lists its chart once its player shows it again', async () => {
  const played = charts[1]!;
  const [alice, bob] = [await signUp(), await signUp()];
  const db = openDatabase(env.DB);
  const id = await scoreIdOf(await submit(alice, played, 5));
  await db.insert(scoreReport).values({ scoreId: id, reporterId: bob.userId, reason: 'x', createdAt: new Date(1) });
  await holdPlay(db, 'score', id, { moderatorId: bob.userId, note: '', now: 2 });
  await scoreIdOf(await submit(bob, played, 7));
  expect(await statusOf(played)).toBe('provisional');

  await env.DB.prepare('update score set moderated = 0 where id = ?').bind(id).run();
  await setHidden(alice, id, false);
  expect(await statusOf(played)).toBe('listed');
});

test('a play stored just before the database is lost lists its chart', async () => {
  const played = charts[2]!;
  const [alice, bob] = [await signUp(), await signUp()];
  await scoreIdOf(await submit(alice, played, 5));

  // The database is lost at every call after the one that stores the play.
  const stored = async () =>
    (await env.DB.prepare('select count(*) as plays from score where user_id = ?')
      .bind(bob.userId)
      .first<number>('plays')) === 1;
  const DB = interceptCalls(env.DB, async () => {
    if (await stored()) throw new Error('D1_ERROR: network connection lost');
  });
  expect((await submit(bob, played, 7, { ...env, DB })).status).toBe(500);
  expect(await stored()).toBe(true);
  // The play sent again answers for the stored one, and stores nothing.
  expect((await submit(bob, played, 7)).status).toBe(200);
  expect(await statusOf(played)).toBe('listed');
});
