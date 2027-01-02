import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { claimAccount } from '../accounts.ts';
import { createApp } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import type { Env } from '../env.ts';
import { followProfile } from '../profiles.ts';
import { recomputeBests } from '../scoring/bests.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from '../test-support/courses.ts';
import { playFixtures, type Player } from '../test-support/plays.ts';
import { makeChart, makeReplay, ORIGIN, startTestBindings, submissionBody } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let db: Database;
let moderator: Player;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const { signIn, addChart, addPlay } = playFixtures(() => env, fetchApp);

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  db = openDatabase(env.DB);
  moderator = await signIn();
  await claimAccount(db, moderator.userId);
  env.MODERATOR_SUBS = `someone, ${moderator.userId}`;
});
afterAll(async () => dispose());

const get = (path: string, who?: Player) =>
  fetchApp(path, { headers: { 'accept-language': 'en', ...(who === undefined ? {} : { cookie: who.cookie }) } });
const text = async (path: string, who?: Player) => (await get(path, who)).text();
const post = (who: Player, path: string, fields: Record<string, string>) =>
  fetchApp(path, {
    method: 'POST',
    headers: { cookie: who.cookie, origin: ORIGIN, 'accept-language': 'en' },
    body: new URLSearchParams(fields),
  });
const act = async (path: string, fields: Record<string, string>) => {
  const response = await post(moderator, `/moderation/${path}`, fields);
  expect(response.status).toBe(303);
  return response.headers.get('location');
};
const show = (who: Player, path: string, hidden = false) =>
  fetchApp(`/api/v0/${path}`, {
    method: 'PATCH',
    headers: { cookie: who.cookie, origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ hidden }),
  });
const bestOf = (player: Player, table = 'best_score') =>
  env.DB.prepare(`select max(best_ex) as ex from ${table} where user_id = ?`).bind(player.userId).first('ex');
const actionsOn = async (player: Player) =>
  (
    await env.DB.prepare('select action, note, moderator_id from moderation_action where player_id = ? order by id')
      .bind(player.userId)
      .all()
  ).results;

describe('a play', () => {
  test('is hidden from its own page without a report, for a reason kept in the history', async () => {
    const [player, other] = [await signIn(), await signIn()];
    const fingerprint = await addChart('direct-hold', 100);
    const id = await addPlay(player, fingerprint, { ex: 50 });
    expect(await text(`/scores/${id}`, other)).not.toContain('data-moderator-tools');
    expect(await text(`/scores/${id}`, moderator)).toContain('data-moderator-tools');

    expect((await post(moderator, `/moderation/scores/${id}`, { action: 'hold', note: ' ' })).status).toBe(400);
    expect((await post(moderator, `/moderation/scores/${id}`, { action: 'suspend', note: 'x' })).status).toBe(400);
    expect((await post(moderator, `/moderation/scores/${id}`, { action: 'toString', note: 'x' })).status).toBe(400);
    expect((await post(other, `/moderation/scores/${id}`, { action: 'hold', note: 'x' })).status).toBe(404);
    expect(await bestOf(player)).toBe(50);

    expect(await act(`scores/${id}`, { action: 'hold', note: 'impossible inputs', from: 'page' })).toBe(
      `/scores/${id}`,
    );
    expect(await bestOf(player)).toBeNull();
    expect((await get(`/scores/${id}`, other)).status).toBe(404);
    expect((await get(`/scores/${id}`)).status).toBe(404);
    // The moderator can still open it, and the player is not told the note.
    expect(await text(`/scores/${id}`, moderator)).toContain('Only the player and moderators can open it.');
    expect(await text(`/scores/${id}`, player)).not.toContain('impossible inputs');
    expect((await show(player, `scores/${id}`)).status).toBe(403);
    // A second hold changes nothing and leaves no entry.
    await act(`scores/${id}`, { action: 'hold', note: 'again' });
    expect(await actionsOn(player)).toEqual([
      { action: 'hold', note: 'impossible inputs', moderator_id: moderator.userId },
    ]);

    const held = await text('/moderation?view=held', moderator);
    expect(held).toContain('direct-hold');
    expect(held).toContain('50');
    expect(await text('/moderation?view=history', moderator)).toContain('impossible inputs');
    expect(await act(`scores/${id}`, { action: 'release' })).toBe('/moderation?view=held');
    // Hidden by the player alone now: no longer the moderator's to open, and the player's to show.
    expect((await get(`/scores/${id}`, moderator)).status).toBe(404);
    expect((await show(player, `scores/${id}`)).status).toBe(200);
    expect(await bestOf(player)).toBe(50);
  });

  test('moderators download the replay of what they hid, and of no play its player hid', async () => {
    const [player, other] = [await signIn(), await signIn()];
    const fingerprint = await addChart('held-replay', 100);
    const [held, own] = [
      await addPlay(player, fingerprint, { ex: 50 }),
      await addPlay(player, fingerprint, { ex: 40, hidden: true }),
    ];
    await env.BLOBS.put('r', '{}');
    await act(`scores/${held}`, { action: 'hold', note: 'x' });
    expect((await get(`/api/v0/scores/${held}/replay`, moderator)).status).toBe(200);
    expect((await get(`/api/v0/scores/${held}/replay`, other)).status).toBe(404);
    expect((await get(`/api/v0/scores/${own}/replay`, moderator)).status).toBe(404);
  });
});

test('a course run is reported, hidden and released as a play is', async () => {
  const [player, other] = [await signIn(), await signIn()];
  const charts = [stageChart('12'), stageChart('13')];
  const submitted = await submitCourse(fetchApp, player.cookie, courseBody(courseRun(charts, [10, 8]), charts));
  expect(submitted.status).toBe(201);
  const { courseScoreId: id } = (await submitted.json()) as CourseOutcome;
  const best = await bestOf(player, 'course_best_score');
  expect(best).toBeGreaterThan(0);

  expect(await text(`/course-scores/${id}`, other)).toContain('Report this course run');
  expect((await post(player, `/course-scores/${id}/report`, { reason: 'mine' })).status).toBe(404);
  expect((await post(other, `/course-scores/${id}/report`, { reason: 'odd carry' })).status).toBe(303);
  expect(await text(`/course-scores/${id}`, other)).toContain('Report received.');
  const queue = await text('/moderation', moderator);
  expect(queue).toContain('odd carry');
  expect(queue).toContain(`@${other.handle}`);

  // The report is the reason.
  expect(await act(`course-scores/${id}`, { action: 'hold' })).toBe('/moderation');
  expect(await text('/moderation', moderator)).not.toContain('odd carry');
  expect(await bestOf(player, 'course_best_score')).toBeNull();
  expect((await get(`/course-scores/${id}`, other)).status).toBe(404);
  expect((await get(`/course-scores/${id}`, moderator)).status).toBe(200);
  const own = await text(`/course-scores/${id}`, player);
  expect(own).toContain('A moderator has hidden this play');
  expect(own).not.toContain('data-account-action="show-score"');
  const refused = await show(player, `course-scores/${id}`);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual({ error: 'score-moderated' });

  await act(`course-scores/${id}`, { action: 'release' });
  expect((await show(player, `course-scores/${id}`)).status).toBe(200);
  expect(await bestOf(player, 'course_best_score')).toBe(best);
});

describe('a player', () => {
  test('whose profile is hidden shows a new account’s, and gets their own back as they last left it', async () => {
    const [player, other] = [await signIn(), await signIn()];
    await env.DB.prepare(
      `update profile set display_name = 'Rude name', bio = 'rude bio', links = '["https://rude.example/"]' where user_id = ?`,
    )
      .bind(player.userId)
      .run();
    const page = `/players/${player.handle}`;
    expect((await post(player, `${page}/report`, { reason: 'me' })).status).toBe(404);
    expect((await post(other, '/players/nobody_here/report', { reason: 'x' })).status).toBe(404);
    expect((await post(other, `${page}/report`, { reason: 'insults' })).status).toBe(303);
    expect(await text('/moderation', moderator)).toContain('insults');

    await act(`players/${player.userId}`, { action: 'hide-profile' });
    expect(await text('/moderation', moderator)).not.toContain('insults');
    for (const who of [other, undefined]) {
      const shown = await text(page, who);
      expect(shown).not.toContain('Rude name');
      expect(shown).not.toContain('rude');
    }
    // The moderator reads what is hidden, to decide on it; the player is told, and cannot edit it.
    expect(await text(page, moderator)).toContain('rude bio');
    const own = await text(page, player);
    expect(own).toContain('A moderator has hidden your profile');
    expect(own).not.toContain('id="player-bio"');
    expect((await post(player, `${page}/bio`, { bio: 'new' })).status).toBe(403);

    // What Accounts sends meanwhile stays hidden too, and a second hiding does not keep the defaults instead.
    await followProfile(db, player.userId, { handle: player.handle, displayName: 'Another name' });
    await act(`players/${player.userId}`, { action: 'hide-profile', note: 'again' });
    expect(await text(page)).not.toContain('Another name');
    expect(await text('/moderation?view=held', moderator)).toContain(player.handle);

    expect(await act(`players/${player.userId}`, { action: 'show-profile', from: 'page' })).toBe(page);
    const restored = await text(page);
    expect(restored).toContain('Another name');
    expect(restored).toContain('rude bio');
    expect(restored).toContain('https://rude.example/');
    expect((await actionsOn(player)).map(({ action }) => action)).toEqual(['hide-profile', 'show-profile']);
  });

  test('who is suspended has no play seen or taken, until the suspension is lifted', async () => {
    const [player, other] = [await signIn(), await signIn()];
    const fingerprint = await addChart('suspended', 100);
    const shown = await addPlay(player, fingerprint, { ex: 50 });
    const also = await addPlay(player, fingerprint, { ex: 45 });
    const held = await addPlay(player, fingerprint, { ex: 60 });
    const own = await addPlay(player, fingerprint, { ex: 70, hidden: true });
    await act(`scores/${held}`, { action: 'hold', note: 'x' });
    await db.batch(recomputeBests(db, 'chart', { userIds: [player.userId] }, 1));
    expect(await bestOf(player)).toBe(50);
    const page = `/players/${player.handle}`;
    const chart = makeChart(['#00111:0101010101010101', '#00211:01010000']);
    const submit = (hits: number) =>
      fetchApp('/api/v0/scores', {
        method: 'POST',
        headers: {
          cookie: player.cookie,
          origin: ORIGIN,
          'content-encoding': 'gzip',
          'content-type': 'application/json',
        },
        body: submissionBody(makeReplay(chart, { noteCount: 10, hits }), chart.playDocument, chart.chartDocument),
      });

    expect((await post(moderator, `/moderation/players/${player.userId}`, { action: 'suspend' })).status).toBe(400);
    expect(await act(`players/${player.userId}`, { action: 'suspend', note: 'cheats', from: 'page' })).toBe(page);
    expect(await bestOf(player)).toBeNull();
    expect((await get(`/scores/${shown}`, other)).status).toBe(404);
    expect((await get(`/scores/${shown}`, moderator)).status).toBe(200);
    expect(await text(`/scores/${shown}`, player)).toContain('Hidden while your account is suspended');
    expect(await text(page, player)).toContain('Your account is suspended');
    expect(await text(page, other)).not.toContain('suspended');
    for (const id of [shown, own]) expect((await show(player, `scores/${id}`)).status).toBe(403);
    // The player hides one of them themselves: lifting the suspension leaves it hidden.
    expect((await show(player, `scores/${also}`, true)).status).toBe(200);

    const refused = await submit(4);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'account-suspended' });
    const charts = [stageChart('14'), stageChart('15')];
    const run = await submitCourse(fetchApp, player.cookie, courseBody(courseRun(charts, [10, 8]), charts));
    expect(run.status).toBe(403);
    expect(await text('/moderation?view=suspended', moderator)).toContain(player.handle);

    expect(await act(`players/${player.userId}`, { action: 'lift-suspension' })).toBe('/moderation?view=suspended');
    expect(await bestOf(player)).toBe(50);
    expect((await get(`/scores/${shown}`, other)).status).toBe(200);
    for (const id of [also, held, own]) expect((await get(`/scores/${id}`, other)).status).toBe(404);
    expect((await submit(4)).status).toBe(201);
    const history = await text(page, moderator);
    expect(history).toContain('cheats');
    expect(await text(page, player)).not.toContain('cheats');
  });
});

test('a play stored while its player is being suspended is hidden too', async () => {
  const player = await signIn();
  const chart = makeChart(['#00111:0101010101010101', '#00212:01010000']);
  // The suspension lands after the check that lets the submission in, and before its batch.
  const blobs = new Proxy(env.BLOBS, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property);
      if (typeof value !== 'function') return value;
      if (property !== 'put') return value.bind(target);
      return async (...args: unknown[]) => {
        await env.DB.prepare('insert or ignore into player_suspension (user_id) values (?)').bind(player.userId).run();
        return value.apply(target, args);
      };
    },
  });
  const response = await app.request(
    `${ORIGIN}/api/v0/scores`,
    {
      method: 'POST',
      headers: {
        cookie: player.cookie,
        origin: ORIGIN,
        'content-encoding': 'gzip',
        'content-type': 'application/json',
      },
      body: submissionBody(makeReplay(chart, { noteCount: 10, hits: 5 }), chart.playDocument, chart.chartDocument),
    },
    { ...env, BLOBS: blobs },
  );
  expect(response.status).toBe(403);
  const stored = env.DB.prepare('select hidden, withheld from score where user_id = ?').bind(player.userId);
  expect(await stored.first()).toEqual({ hidden: 1, withheld: 1 });
  expect(await bestOf(player)).toBeNull();
});
