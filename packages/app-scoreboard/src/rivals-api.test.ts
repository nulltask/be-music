import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { resolveRivalLimit } from './rivals.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

type Rivals = { rivals: Array<{ handle: string }>; limit: number; allowRivals: boolean };
type Blocks = { blocks: Array<{ handle: string }> };

async function signIn(): Promise<{ cookie: string; handle: string }> {
  const cookie = await signInAnonymously(fetchApp);
  const me = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
  return { cookie, handle: me.handle };
}

const call = (cookie: string, method: string, path: string, body?: unknown) =>
  fetchApp(`/api/v0${path}`, {
    method,
    headers: { cookie, origin: ORIGIN, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const handles = (rivals: Rivals) => rivals.rivals.map((entry) => entry.handle);

async function submitPlay(cookie: string, chart: TestChart, hits: number) {
  const replay = makeReplay(chart, { noteCount: 10, hits });
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'be-music-client': 'be-music-web/0.5.0 (engine 0.8.0; build test)',
      cookie,
      origin: ORIGIN,
    },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
}

describe('resolveRivalLimit', () => {
  test('takes a positive whole number and falls back to 100', () => {
    expect(resolveRivalLimit('25')).toBe(25);
    expect(resolveRivalLimit(undefined)).toBe(100);
    expect(resolveRivalLimit('0')).toBe(100);
    expect(resolveRivalLimit('2.5')).toBe(100);
    expect(resolveRivalLimit('many')).toBe(100);
  });
});

describe('rivals', () => {
  test('needs a session', async () => {
    expect((await fetchApp('/api/v0/me/rivals')).status).toBe(401);
    expect((await fetchApp('/api/v0/me/blocks')).status).toBe(401);
  });

  test('a player adds and removes a rival, one way', async () => {
    const me = await signIn();
    const other = await signIn();

    const added = await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`);
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ rivals: [{ handle: other.handle }], limit: 100, allowRivals: true });
    // Adding again changes nothing; handles are case-insensitive.
    expect((await call(me.cookie, 'PUT', `/me/rivals/${other.handle.toUpperCase()}`)).status).toBe(200);
    // The rival does not follow back.
    expect(handles((await (await call(other.cookie, 'GET', '/me/rivals')).json()) as Rivals)).toEqual([]);

    expect((await call(me.cookie, 'DELETE', `/me/rivals/${other.handle}`)).status).toBe(204);
    expect(handles((await (await call(me.cookie, 'GET', '/me/rivals')).json()) as Rivals)).toEqual([]);
  });

  test('refuses oneself and a handle nobody has', async () => {
    const me = await signIn();
    const self = await call(me.cookie, 'PUT', `/me/rivals/${me.handle}`);
    expect(self.status).toBe(400);
    expect(await self.json()).toEqual({ error: 'cannot-rival-yourself' });
    expect((await call(me.cookie, 'PUT', '/me/rivals/nobody_here')).status).toBe(404);
    expect((await call(me.cookie, 'DELETE', '/me/rivals/nobody_here')).status).toBe(404);
  });

  test('a player who stops allowing rivals loses their followers and cannot be added', async () => {
    const me = await signIn();
    const other = await signIn();
    expect((await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`)).status).toBe(201);

    const off = await call(other.cookie, 'PATCH', '/me/rivals', { allowRivals: false });
    expect(await off.json()).toMatchObject({ allowRivals: false });
    expect(handles((await (await call(me.cookie, 'GET', '/me/rivals')).json()) as Rivals)).toEqual([]);
    const refused = await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'rivals-not-allowed' });

    await call(other.cookie, 'PATCH', '/me/rivals', { allowRivals: true });
    expect((await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`)).status).toBe(201);
  });

  test('a block drops the follower and answers like the setting', async () => {
    const me = await signIn();
    const other = await signIn();
    expect((await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`)).status).toBe(201);

    const blocked = await call(other.cookie, 'PUT', `/me/blocks/${me.handle}`);
    expect(blocked.status).toBe(201);
    expect(((await blocked.json()) as Blocks).blocks.map((entry) => entry.handle)).toEqual([me.handle]);
    expect((await call(other.cookie, 'PUT', `/me/blocks/${me.handle}`)).status).toBe(200);
    expect(handles((await (await call(me.cookie, 'GET', '/me/rivals')).json()) as Rivals)).toEqual([]);
    const refused = await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'rivals-not-allowed' });
    expect((await call(other.cookie, 'PUT', `/me/blocks/${other.handle}`)).status).toBe(400);

    expect((await call(other.cookie, 'DELETE', `/me/blocks/${me.handle}`)).status).toBe(204);
    expect((await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`)).status).toBe(201);
  });

  test('stops at the limit', async () => {
    const limited = { ...env, RIVAL_LIMIT: '1' };
    const request = (cookie: string, method: string, path: string) =>
      Promise.resolve(app.request(`${ORIGIN}/api/v0${path}`, { method, headers: { cookie, origin: ORIGIN } }, limited));
    const me = await signIn();
    const first = await signIn();
    const second = await signIn();
    expect((await request(me.cookie, 'PUT', `/me/rivals/${first.handle}`)).status).toBe(201);
    const over = await request(me.cookie, 'PUT', `/me/rivals/${second.handle}`);
    expect(over.status).toBe(409);
    expect(await over.json()).toEqual({ error: 'rival-limit' });
    // A rival already there is not a new one.
    expect((await request(me.cookie, 'PUT', `/me/rivals/${first.handle}`)).status).toBe(200);
  });

  test('the ranking of rivals holds only the rivals, guests included, ranked among themselves', async () => {
    const chart = makeChart(['#00111:0101010101010101', '#00211:01010000']);
    const me = await signIn();
    const strong = await signIn();
    const weak = await signIn();
    const stranger = await signIn();
    await submitPlay(me.cookie, chart, 9);
    await submitPlay(strong.cookie, chart, 8);
    await submitPlay(weak.cookie, chart, 3);
    await submitPlay(stranger.cookie, chart, 10);
    await call(me.cookie, 'PUT', `/me/rivals/${strong.handle}`);
    await call(me.cookie, 'PUT', `/me/rivals/${weak.handle}`);

    const path = `/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard?ruleset=lr2&rivals=1`;
    expect((await fetchApp(`/api/v0${path}`)).status).toBe(401);
    const ranking = (await (await call(me.cookie, 'GET', path)).json()) as {
      entries: Array<{ handle: string; rank: number; exScore: number }>;
      players: number;
    };
    expect(ranking.players).toBe(2);
    expect(ranking.entries.map((entry) => [entry.handle, entry.rank, entry.exScore])).toEqual([
      [strong.handle, 1, 16],
      [weak.handle, 2, 6],
    ]);
  });

  test('the pages offer the buttons: another player’s page, and the rivals page', async () => {
    const me = await signIn();
    const other = await signIn();
    const page = (cookie?: string) =>
      fetchApp(`/players/${other.handle}`, cookie !== undefined ? { headers: { cookie } } : undefined).then(
        (response) => response.text(),
      );
    // Signed out, and on one's own page, there is nothing to press.
    expect(await page()).not.toContain('data-account-action="add-rival"');
    expect(await page(other.cookie)).not.toContain('data-account-action="add-rival"');
    expect(await page(me.cookie)).toContain('data-account-action="add-rival"');

    await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`);
    expect(await page(me.cookie)).toContain('data-account-action="remove-rival"');

    const rivals = await (await fetchApp('/rivals', { headers: { cookie: me.cookie } })).text();
    expect(rivals).toContain(`data-player-handle="${other.handle}"`);
    expect(rivals).toContain('data-account-action="disallow-rivals"');
    const signedOut = await (await fetchApp('/rivals')).text();
    expect(signedOut).not.toContain('data-account-action="disallow-rivals"');
  });

  test('a course ranking takes the same switch', async () => {
    const me = await signIn();
    const path = '/courses/bmcfp0%3Anobody/scoreboard?ruleset=lr2&rivals=1';
    expect((await fetchApp(`/api/v0${path}`)).status).toBe(401);
    const ranking = await call(me.cookie, 'GET', path);
    expect(ranking.status).toBe(200);
    expect(await ranking.json()).toMatchObject({ entries: [], players: 0 });
  });
});
