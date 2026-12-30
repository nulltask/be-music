import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import { openDatabase } from './db/client.ts';
import { loadChartStats, loadCourseStats } from './pages/stats.ts';
import { loadPlayRanking } from './ranking-plays.ts';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { listFollowers, loadRivalHandles, resolveRivalLimit } from './rivals.ts';
import { movedRivalOrder } from './pages/rivals.ts';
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

async function rivalFilter(handle: string) {
  const viewer = await env.DB.prepare('select user_id from profile where handle = ?')
    .bind(handle)
    .first<{ user_id: string }>();
  return {
    viewerId: viewer!.user_id,
    rivalsOf: viewer!.user_id,
    includeAnonymous: true,
    playedHereOnly: false,
    assisted: false,
    ruleset: 'lr2' as const,
  };
}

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

describe('movedRivalOrder', () => {
  test('moves one rival a place and keeps the others in order', () => {
    const players = ['a', 'b', 'c'].map((handle) => ({ handle }));
    expect(movedRivalOrder(players, 1, 0)).toEqual(['b', 'a', 'c']);
    expect(movedRivalOrder(players, 1, 2)).toEqual(['a', 'c', 'b']);
    expect(movedRivalOrder(players, 0, 0)).toEqual(['a', 'b', 'c']);
  });
});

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

  test('a player puts their rivals in order; a new one goes last', async () => {
    const me = await signIn();
    const [a, b, c] = [await signIn(), await signIn(), await signIn()];
    for (const rival of [a, b]) await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    const list = async () => handles((await (await call(me.cookie, 'GET', '/me/rivals')).json()) as Rivals);
    expect(await list()).toEqual([a.handle, b.handle]);

    const reordered = await call(me.cookie, 'PATCH', '/me/rivals', { order: [b.handle, a.handle.toUpperCase()] });
    expect(reordered.status).toBe(200);
    expect(handles((await reordered.json()) as Rivals)).toEqual([b.handle, a.handle]);
    // A new rival goes after the ones already ordered; removing one keeps the others' order.
    await call(me.cookie, 'PUT', `/me/rivals/${c.handle}`);
    expect(await list()).toEqual([b.handle, a.handle, c.handle]);
    await call(me.cookie, 'DELETE', `/me/rivals/${a.handle}`);
    expect(await list()).toEqual([b.handle, c.handle]);
    // Setting the order leaves the allow setting alone, and the other way round.
    const both = (await (
      await call(me.cookie, 'PATCH', '/me/rivals', { order: [c.handle, b.handle] })
    ).json()) as Rivals;
    expect(both).toMatchObject({ allowRivals: true });
    await call(me.cookie, 'PATCH', '/me/rivals', { allowRivals: false });
    expect(await list()).toEqual([c.handle, b.handle]);
    await call(me.cookie, 'PATCH', '/me/rivals', { allowRivals: true });
  });

  test('refuses an order that is not every rival once', async () => {
    const me = await signIn();
    const [a, b, stranger] = [await signIn(), await signIn(), await signIn()];
    for (const rival of [a, b]) await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    const patch = (order: string[]) => call(me.cookie, 'PATCH', '/me/rivals', { order });
    const refused = async (order: string[], status: number, error: string) => {
      const response = await patch(order);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    };
    await refused([a.handle, stranger.handle], 400, 'invalid-rival-order');
    await refused([a.handle, a.handle], 400, 'invalid-rival-order');
    // A list made before a rival was added elsewhere leaves that rival out.
    await refused([b.handle], 409, 'rival-order-stale');
    expect(handles((await (await call(me.cookie, 'GET', '/me/rivals')).json()) as Rivals)).toEqual([
      a.handle,
      b.handle,
    ]);
    expect((await fetchApp('/api/v0/me/rivals', { method: 'PATCH', body: '{"order":[]}' })).status).not.toBe(200);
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

  test('a player sees who has them as a rival, and nobody else does', async () => {
    const me = await signIn();
    const fan = await signIn();
    const friend = await signIn();
    const stranger = await signIn();
    const db = openDatabase(env.DB);
    const userIdOf = async (handle: string) =>
      (await env.DB.prepare('select user_id from profile where handle = ?').bind(handle).first<{ user_id: string }>())!
        .user_id;
    const followers = async () =>
      (await listFollowers(db, await userIdOf(me.handle))).map(({ handle, mutual }) => ({ handle, mutual }));

    expect(await followers()).toEqual([]);
    await call(fan.cookie, 'PUT', `/me/rivals/${me.handle}`);
    await call(friend.cookie, 'PUT', `/me/rivals/${me.handle}`);
    await call(me.cookie, 'PUT', `/me/rivals/${friend.handle}`);
    // Newest first; a follower I have as a rival too is mutual. My own rivals are not followers.
    expect(await followers()).toEqual([
      { handle: friend.handle, mutual: true },
      { handle: fan.handle, mutual: false },
    ]);

    const page = async (cookie: string) => (await fetchApp('/rivals', { headers: { cookie } })).text();
    // The buttons a row offers, as "action handle" pairs.
    const buttons = (html: string) =>
      [...html.matchAll(/data-account-action="([^"]+)"\s+data-player-handle="([^"]+)"/g)].map(
        ([, action, handle]) => `${action} ${handle}`,
      );
    const english = await page(me.cookie);
    expect(english).toMatch(/Players who added you as a rival.*?2 players.*?Mutual rivals/s);
    const japanese = await (await fetchApp('/rivals?lang=ja', { headers: { cookie: me.cookie } })).text();
    expect(japanese).toMatch(/あなたをライバルに登録した人.*?2 人.*?相互ライバル/s);
    expect(japanese).toContain('ライバルに追加');
    expect(japanese).toContain('ブロック');
    expect(english).toMatch(
      /open-stop-rivals.*?<dialog\b.*?2 players’ rival lists.*?Cancel.*?data-account-action="disallow-rivals".*?<\/dialog>/s,
    );
    expect(japanese).toMatch(/ライバル登録の受付.*?受付を停止.*?登録している2人.*?キャンセル.*?受付を停止/s);
    expect(english).toMatch(/data-account-action="block-player"[^>]*data-block-name=/);
    expect(japanese).toMatch(/ブロックしたプレイヤー.*?0 人.*?ブロックしているプレイヤーはいません。/s);
    const mine = buttons(english);
    expect(mine).toContain(`add-rival ${fan.handle}`);
    expect(mine).toContain(`block-player ${fan.handle}`);
    expect(mine).not.toContain(`add-rival ${friend.handle}`);
    expect(mine).toContain(`block-player ${friend.handle}`);
    // Another player's page lists their own followers only.
    expect(buttons(await page(stranger.cookie))).not.toContain(`block-player ${fan.handle}`);

    // A block takes the follower off; so does turning rivals off.
    await call(me.cookie, 'PUT', `/me/blocks/${fan.handle}`);
    expect((await followers()).map(({ handle }) => handle)).toEqual([friend.handle]);
    expect(await page(me.cookie)).toContain('1 player’s rival list');
    expect(await page(me.cookie)).toMatch(/Blocked players.*?1 player.*?Unblock/s);
    const blockedPage = await (await fetchApp('/rivals?lang=ja', { headers: { cookie: me.cookie } })).text();
    expect(blockedPage).toMatch(/ブロックしたプレイヤー.*?1 人.*?ブロックを解除/s);
    await call(me.cookie, 'PATCH', '/me/rivals', { allowRivals: false });
    expect(await followers()).toEqual([]);
    const stopped = await page(me.cookie);
    expect(stopped).toMatch(/0 players.*?You’re not currently allowing other players.*?Resume registration/s);
    expect(stopped).not.toContain('id="stop-rivals"');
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
    const another = await signIn();
    const attempts = await Promise.all(
      [first, second].map((target) => request(another.cookie, 'PUT', `/me/rivals/${target.handle}`)),
    );
    expect(attempts.map((response) => response.status).sort((a, b) => a - b)).toEqual([201, 409]);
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
    const response = await call(me.cookie, 'GET', path);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const ranking = (await response.json()) as {
      entries: Array<{ handle: string; rank: number; exScore: number }>;
      players: number;
    };
    expect(ranking.players).toBe(2);
    const db = openDatabase(env.DB);
    const filter = { ...(await rivalFilter(me.handle)), chartFingerprint: chart.chartFingerprint };
    expect(await loadChartStats(db, filter)).toMatchObject({ players: 2, plays: 2, lamps: { total: 2 } });
    const every = () => loadPlayRanking(db, filter, { everyPlay: true }, { offset: 0, limit: 10 });
    expect((await every()).players).toBe(2);
    await env.DB.prepare("update score_result set outcome='truncated' where ruleset='lr2' and ex_score=16").run();
    expect((await every()).entries.map((row) => row.handle)).toEqual([weak.handle]);
    expect(ranking.entries.map((entry) => [entry.handle, entry.rank, entry.exScore])).toEqual([
      [strong.handle, 1, 16],
      [weak.handle, 2, 6],
    ]);
  });

  test('the ranking of rivals tells of a chart not listed yet once the player has a record on it', async () => {
    const chart = makeChart(['#00111:0101010101010101', '#00213:01010000']);
    const [me, rival, stranger] = [await signIn(), await signIn(), await signIn()];
    await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    await submitPlay(rival.cookie, chart, 8);
    await submitPlay(stranger.cookie, chart, 10);
    const path = `/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard?ruleset=lr2&rivals=1`;
    const ranked = async () => {
      const { entries } = (await (await call(me.cookie, 'GET', path)).json()) as { entries: { handle: string }[] };
      return entries.map(({ handle }) => handle);
    };
    expect(await ranked()).toEqual([]);
    await submitPlay(me.cookie, chart, 5);
    expect(await ranked()).toEqual([rival.handle]);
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
    expect(await page(me.cookie)).toMatch(/data-account-action="block-player"[^>]*data-block-name=/);

    const empty = await (await fetchApp('/rivals', { headers: { cookie: me.cookie } })).text();
    expect(empty).toMatch(/0 \/ 100.*?<details(?![^>]* open)[^>]*>.*?<\/details>.*?You haven’t added any rivals yet/s);
    const emptyJapanese = await (await fetchApp('/rivals?lang=ja', { headers: { cookie: me.cookie } })).text();
    expect(emptyJapanese).toContain('まだライバルを登録していません。');
    expect(emptyJapanese).toContain('受付を再開するまで');
    expect(empty).toContain('until you resume registration');
    expect(emptyJapanese).toContain('あなたをライバルに登録しているプレイヤーはまだいません。');
    await call(me.cookie, 'PUT', `/me/rivals/${other.handle}`);
    expect(await page(me.cookie)).toContain('data-account-action="remove-rival"');

    const rivals = await (await fetchApp('/rivals', { headers: { cookie: me.cookie } })).text();
    expect(rivals).toContain(`data-player-handle="${other.handle}"`);
    expect(rivals).toMatch(
      /Add rivals to compare scores.*?Your rivals.*?1 \/ 100.*?<details .*?Managing and using rivals.*?Rival order.*?Select RIVAL as your score target or ghost.*?What your rivals can see.*?<\/details>/s,
    );
    const japanese = await (await fetchApp('/rivals?lang=ja', { headers: { cookie: me.cookie } })).text();
    expect(japanese).toMatch(
      /ランキングでスコアを比較.*?自分のライバル.*?1 \/ 100 人.*?ライバルの設定と使い方.*?並び順.*?ゴーストで「RIVAL」を選んでください.*?相手からの見え方/s,
    );
    // One rival: both move buttons are there, and neither has an order to send.
    expect(rivals).toContain('data-account-action="reorder-rivals"');
    expect(rivals).not.toContain('data-rival-order=');
    expect(rivals).toContain('data-account-action="disallow-rivals"');
    const signedOut = await (await fetchApp('/rivals')).text();
    expect(signedOut).not.toContain('data-account-action="disallow-rivals"');
    expect(signedOut).toMatch(
      /Add rivals to compare scores.*?Add your first rival.*?You need an account.*?data-account-action="open-sign-in".*?Sign up or sign in/s,
    );
    const signedOutJapanese = await (await fetchApp('/rivals?lang=ja')).text();
    expect(signedOutJapanese).toMatch(
      /ランキングでスコアを比較.*?ライバルを登録しよう.*?アカウントが必要です。.*?data-account-action="open-sign-in".*?新規登録・ログイン/s,
    );
  });

  test("a chart ranking offers a rival button on every other player's row", async () => {
    const chart = makeChart(['#00111:0101010101010101', '#00311:01010000']);
    const me = await signIn();
    const rival = await signIn();
    const stranger = await signIn();
    await submitPlay(me.cookie, chart, 9);
    await submitPlay(rival.cookie, chart, 8);
    await submitPlay(stranger.cookie, chart, 3);
    // Guest plays do not list a chart; the buttons are on a listed chart's ranking only.
    await env.DB.prepare("update chart set status = 'listed' where chart_fingerprint = ?")
      .bind(chart.chartFingerprint)
      .run();
    await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    const page = (cookie?: string) =>
      fetchApp(
        `/charts/${encodeURIComponent(chart.chartFingerprint)}?ruleset=lr2&anonymous=1`,
        cookie !== undefined ? { headers: { cookie } } : undefined,
      ).then((response) => response.text());

    const signedIn = await page(me.cookie);
    expect(signedIn).toMatch(new RegExp(`data-account-action="remove-rival"\\s+data-player-handle="${rival.handle}"`));
    expect(signedIn).toMatch(new RegExp(`data-account-action="add-rival"\\s+data-player-handle="${stranger.handle}"`));
    // Not on the viewer's own row, and a refusal has somewhere to show.
    expect(signedIn).not.toContain(`data-player-handle="${me.handle}"`);
    expect(signedIn).toContain('data-rival-status');
    const signedOut = await page();
    expect(signedOut).not.toContain('data-account-action="add-rival"');
    expect(signedOut).not.toContain('data-rival-status');
    expect([...(await loadRivalHandles(openDatabase(env.DB), (await rivalFilter(me.handle)).rivalsOf))]).toEqual([
      rival.handle,
    ]);
  });

  test('a course ranking offers the same rival buttons', async () => {
    const me = await signIn();
    const rival = await signIn();
    const stranger = await signIn();
    const charts = [stageChart('14')];
    const play = async (cookie: string, hits: number) => {
      const response = await submitCourse(fetchApp, cookie, courseBody(courseRun(charts, [hits]), charts));
      expect(response.status).toBe(201);
      return ((await response.json()) as CourseOutcome).courseFingerprint;
    };
    const fingerprint = await play(me.cookie, 10);
    await play(rival.cookie, 9);
    await play(stranger.cookie, 8);
    await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    const page = (cookie?: string) =>
      fetchApp(
        `/courses/${encodeURIComponent(fingerprint)}?ruleset=lr2&anonymous=1`,
        cookie !== undefined ? { headers: { cookie } } : undefined,
      ).then((response) => response.text());

    const signedIn = await page(me.cookie);
    expect(signedIn).toMatch(new RegExp(`data-account-action="remove-rival"\\s+data-player-handle="${rival.handle}"`));
    expect(signedIn).toMatch(new RegExp(`data-account-action="add-rival"\\s+data-player-handle="${stranger.handle}"`));
    expect(signedIn).not.toContain(`data-player-handle="${me.handle}"`);
    expect(await page()).not.toContain('data-account-action="add-rival"');
  });

  test('a course ranking takes the same switch', async () => {
    const me = await signIn();
    const path = '/courses/bmcfp0%3Anobody/scoreboard?ruleset=lr2&rivals=1';
    expect((await fetchApp(`/api/v0${path}`)).status).toBe(401);
    const rival = await signIn();
    const stranger = await signIn();
    const charts = [stageChart('13')];
    const play = async (cookie: string, hits: number) => {
      const response = await submitCourse(fetchApp, cookie, courseBody(courseRun(charts, [hits]), charts));
      expect(response.status).toBe(201);
      return ((await response.json()) as CourseOutcome).courseFingerprint;
    };
    const fingerprint = await play(me.cookie, 10);
    await play(stranger.cookie, 9);
    await play(rival.cookie, 8);
    await call(me.cookie, 'PUT', `/me/rivals/${rival.handle}`);
    const filtered = await call(
      me.cookie,
      'GET',
      `/courses/${encodeURIComponent(fingerprint)}/scoreboard?ruleset=lr2&rivals=1`,
    );
    expect(
      await loadCourseStats(openDatabase(env.DB), {
        ...(await rivalFilter(me.handle)),
        courseFingerprint: fingerprint,
      }),
    ).toMatchObject({ players: 1, plays: 1, lamps: { total: 1 } });
    expect(filtered.headers.get('cache-control')).toBe('private, no-store');
    expect(await filtered.json()).toMatchObject({
      players: 1,
      entries: [{ handle: rival.handle, rank: 1, exScore: 16 }],
    });
    const ranking = await call(me.cookie, 'GET', path);
    expect(ranking.status).toBe(200);
    expect(await ranking.json()).toMatchObject({ entries: [], players: 0 });
  });
});
