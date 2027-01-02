import { is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import * as schema from './db/schema.ts';
import type { Env } from './env.ts';
import { listEventsOf } from './events.ts';
import { mergeAccount, MERGED_COLUMNS } from './merge-account.ts';
import { resolveFormerHandle } from './profiles.ts';
import { listBlocks, listFollowers, listRivals } from './rivals.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(async () => {
  await dispose();
});

/** Every column of the schema that refers to an account, as `table.column`: the shared tables have no foreign key. */
const accountColumns = [
  ...[schema.notification, schema.pushSubscription, schema.pushMute].map(
    (table) => `${getTableConfig(table).name}.account_id`,
  ),
  ...Object.values(schema)
    .filter((value) => is(value, SQLiteTable))
    .flatMap((table) => {
      const { name, foreignKeys } = getTableConfig(table);
      return foreignKeys
        .map((key) => key.reference())
        .filter(({ foreignTable }) => foreignTable === schema.user)
        .flatMap(({ columns }) => columns.map((column) => `${name}.${column.name}`));
    }),
];

const run = (statement: string, ...values: unknown[]) =>
  env.DB.prepare(statement)
    .bind(...values)
    .run();

const block = (me: Player, other: Player) =>
  fetchApp(`/api/v0/me/blocks/${other.handle}`, { method: 'PUT', headers: { cookie: me.cookie, origin: ORIGIN } });

const addEvent = (id: string, owner: Player) =>
  run(
    `insert into event (id, owner_user_id, title, ruleset, starts_at, ends_at) values (?1, ?2, ?1, 'lr2', 0, 100)`,
    id,
    owner.userId,
  );
const enter = (event: string, player: Player, at: number) =>
  run('insert into event_entry (event_id, user_id, created_at) values (?, ?, ?)', event, player.userId, at);

const addNotification = (id: string, { userId }: Player, pushAfter: number | null, group = 'g') =>
  run(
    `insert into notification (id, account_id, kind, group_key, items_json, created_at, push_after)
     values (?, ?, 'overtaken', ?, '[{"key":"k"}]', 1, ?)`,
    id,
    userId,
    group,
    pushAfter,
  );

const handles = (players: readonly { handle: string }[]) => players.map(({ handle }) => handle);

describe('mergeAccount', () => {
  test('has one rule for every column that refers to an account', () => {
    const { moved, movedWithTheGuest, left } = MERGED_COLUMNS;
    expect([...moved, ...movedWithTheGuest, ...left].sort()).toEqual([...accountColumns].sort());
  });

  test('leaves the guest no row in the columns it moves, and lets the account go', async () => {
    const [guest, kept, other] = [await signIn(), await signIn(), await signIn()];
    const fingerprint = await addChart('merge-every-column', 100);
    const play = await addPlay(guest, fingerprint, { ex: 10 });
    const theirs = await addPlay(other, fingerprint, { ex: 20 });
    await run('insert into score_report (score_id, reporter_id, reason) values (?, ?, ?)', theirs, guest.userId, 'r');
    await run(
      `insert into chart_file_claim (kind, hash, user_id, chart_fingerprint) values ('md5', 'aa', ?, ?)`,
      guest.userId,
      fingerprint,
    );
    await run(
      `insert into course (course_fingerprint, name, kind, constraints, stage_chart_fingerprints)
       values ('bmcourse0:merge', 'Course', 'grade', '[]', '[]')`,
    );
    await run(
      `insert into course_score (id, submission_id, user_id, course_fingerprint, played_ruleset, gauge, assisted,
         assist_flags, verification, server_engine, replay_key, stages_played)
       values ('run', 'run', ?, 'bmcourse0:merge', 'lr2', 'GROOVE', 0, '[]', 'L4', 'e', 'r', 1)`,
      guest.userId,
    );
    await run(
      `insert into course_best_score (user_id, course_fingerprint, ruleset, assisted, best_ex, best_ex_score_id,
         best_ex_at, best_lamp, best_lamp_score_id, min_miss, min_miss_score_id, play_count, updated_at)
       values (?, 'bmcourse0:merge', 'lr2', 0, 1, 'run', 1, 1, 'run', 1, 'run', 1, 1)`,
      guest.userId,
    );
    await run(
      `insert into course_score_report (course_score_id, reporter_id, reason) values ('run', ?, 'r')`,
      guest.userId,
    );
    await run(
      `insert into player_report (player_id, reporter_id, reason) values (?, ?, 'r')`,
      other.userId,
      guest.userId,
    );
    await run(
      `insert into player_report (player_id, reporter_id, reason) values (?, ?, 'r')`,
      guest.userId,
      other.userId,
    );
    await run('insert into player_suspension (user_id) values (?)', guest.userId);
    await run(
      `insert into moderation_action (action, subject_kind, subject_id, player_id, moderator_id)
       values ('suspend', 'player', ?1, ?1, 'm')`,
      guest.userId,
    );
    await follow(guest, other);
    await follow(other, guest);
    const [blocked, blocker] = [await signIn(), await signIn()];
    await block(guest, blocked);
    await block(blocker, guest);
    await addEvent('owned', guest);
    await enter('owned', guest, 1);
    await run('insert into handle_history (handle, user_id) values (?, ?)', 'guest_before', guest.userId);
    await run(`insert into oidc_identity (issuer, subject, user_id) values ('i', 'guest', ?)`, guest.userId);

    await addNotification('n', guest, null);
    await run(
      `insert into push_subscription (endpoint, account_id, p256dh, auth, locale, created_at) values ('e', ?, 'p', 'a', 'en', 1)`,
      guest.userId,
    );
    await run(`insert into push_mute (account_id, kind) values (?, 'overtaken')`, guest.userId);

    const rowsOf = async (columns: readonly string[]) => {
      const counts: Record<string, number> = {};
      for (const name of columns) {
        const [table, column] = name.split('.');
        const statement = env.DB.prepare(`select count(*) as n from ${table} where ${column} = ?`);
        counts[name] = (await statement.bind(guest.userId).first<{ n: number }>())!.n;
      }
      return counts;
    };
    const { moved, movedWithTheGuest } = MERGED_COLUMNS;
    // A column this test leaves empty would pass whatever the merge does with it.
    for (const [name, rows] of Object.entries(await rowsOf([...moved, ...movedWithTheGuest])))
      expect(rows, name).toBeGreaterThan(0);

    const db = openDatabase(env.DB);
    await mergeAccount(db, guest.userId, kept.userId);
    expect(await rowsOf(moved)).toEqual(Object.fromEntries(moved.map((name) => [name, 0])));

    await mergeAccount(db, guest.userId, kept.userId, { retire: true });
    expect(await rowsOf(['user.id', ...movedWithTheGuest])).toEqual({ 'user.id': 0, 'oidc_identity.user_id': 0 });
    const holder = env.DB.prepare('select user_id from score where id = ?').bind(play);
    expect(await holder.first()).toEqual({ user_id: kept.userId });
    expect(handles(await listRivals(db, kept.userId))).toEqual([other.handle]);
    expect(handles(await listFollowers(db, kept.userId))).toEqual([other.handle]);
    expect(handles(await listBlocks(db, kept.userId))).toEqual([blocked.handle]);
    expect(handles(await listBlocks(db, blocker.userId))).toEqual([kept.handle]);
    expect((await listEventsOf(db, kept.userId)).map(({ id, owner }) => [id, owner.handle])).toEqual([
      ['owned', kept.handle],
    ]);
    // The pages of the guest and of its former handles lead to the account kept.
    expect(await resolveFormerHandle(db, 'guest_before')).toBe(kept.handle);
    expect(await resolveFormerHandle(db, guest.handle)).toBe(kept.handle);
  });

  test('a suspension follows the guest, whose reports of the account kept are dropped', async () => {
    const [guest, kept] = [await signIn(), await signIn()];
    const fingerprint = await addChart('merge-suspended', 100);
    const own = await addPlay(kept, fingerprint, { ex: 10 });
    const hidden = await addPlay(kept, fingerprint, { ex: 5, hidden: true });
    await run('insert into player_suspension (user_id) values (?)', guest.userId);
    await run(
      `insert into player_report (player_id, reporter_id, reason) values (?, ?, 'r')`,
      kept.userId,
      guest.userId,
    );
    await mergeAccount(openDatabase(env.DB), guest.userId, kept.userId);
    const { results } = await env.DB.prepare('select id, hidden, withheld from score where user_id = ? order by id')
      .bind(kept.userId)
      .all();
    expect(results).toHaveLength(2);
    expect(results).toContainEqual({ id: own, hidden: 1, withheld: 1 });
    expect(results).toContainEqual({ id: hidden, hidden: 1, withheld: 0 });
    const count = (table: string) =>
      env.DB.prepare(`select count(*) as n from ${table} where user_id = ?`).bind(kept.userId).first('n');
    expect(await count('best_score')).toBe(0);
    expect(await count('player_suspension')).toBe(1);
    const reports = env.DB.prepare('select count(*) as n from player_report where player_id = ?').bind(kept.userId);
    expect(await reports.first('n')).toBe(0);
  });

  test('changes nothing for an account merged into itself', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const db = openDatabase(env.DB);
    await mergeAccount(db, me.userId, me.userId, { retire: true });
    expect(handles(await listRivals(db, me.userId))).toEqual([rival.handle]);
  });

  test('keeps both accounts’ notifications, and pushes one of a group that waits in both', async () => {
    const [guest, kept] = [await signIn(), await signIn()];
    await addNotification('guest-same', guest, 5, 'same');
    await addNotification('guest-own', guest, 6, 'own');
    await addNotification('kept-same', kept, 7, 'same');
    await run(`insert into push_mute (account_id, kind) values (?, 'rival-added')`, kept.userId);
    await run(`insert into push_mute (account_id, kind) values (?, 'overtaken')`, guest.userId);
    await mergeAccount(openDatabase(env.DB), guest.userId, kept.userId);
    const { results } = await env.DB.prepare('select id, push_after from notification where account_id = ? order by id')
      .bind(kept.userId)
      .all();
    expect(results).toEqual([
      { id: 'guest-own', push_after: 6 },
      { id: 'guest-same', push_after: null },
      { id: 'kept-same', push_after: 7 },
    ]);
    expect(
      (await env.DB.prepare('select kind from push_mute where account_id = ?').bind(kept.userId).all()).results,
    ).toEqual([{ kind: 'rival-added' }]);
  });

  test('puts the guest’s rivals after those of the account kept, up to the limit', async () => {
    const [guest, kept, a, b, c, d] = await Promise.all(Array.from({ length: 6 }, signIn));
    for (const rival of [a!, b!]) await follow(kept!, rival);
    for (const rival of [c!, kept!, b!, d!]) await follow(guest!, rival);
    await follow(kept!, guest!);
    const db = openDatabase(env.DB);
    // Neither the guest, nor one who blocks the account kept, takes a place under the limit.
    const blocker = await signIn();
    await follow(guest!, blocker);
    await block(blocker, kept!);
    await run('update rival set position = -1 where rival_user_id = ?', blocker.userId);
    await mergeAccount(db, guest!.userId, kept!.userId, { rivalLimit: 3 });
    expect(handles(await listRivals(db, kept!.userId))).toEqual(handles([a!, b!, c!]));
  });

  test('gives no follower to a player who allows none, and none that either account blocks', async () => {
    const db = openDatabase(env.DB);
    const [guest, closed, fan] = [await signIn(), await signIn(), await signIn()];
    await follow(fan, guest);
    await run('update profile set allow_rivals = 0 where user_id = ?', closed.userId);
    await mergeAccount(db, guest.userId, closed.userId);
    expect(await listFollowers(db, closed.userId)).toEqual([]);

    const [other, kept, blocked] = [await signIn(), await signIn(), await signIn()];
    await follow(blocked, kept);
    await follow(kept, blocked);
    await block(other, blocked);
    await mergeAccount(db, other.userId, kept.userId);
    expect(await listFollowers(db, kept.userId)).toEqual([]);
    expect(handles(await listRivals(db, kept.userId))).toEqual([blocked.handle]);
  });

  test('keeps the earlier entry in an event both joined', async () => {
    const [guest, kept, owner] = [await signIn(), await signIn(), await signIn()];
    await addEvent('shared', owner);
    await enter('shared', guest, 10);
    await enter('shared', kept, 20);
    await mergeAccount(openDatabase(env.DB), guest.userId, kept.userId);
    const { results } = await env.DB.prepare(
      `select user_id, created_at from event_entry where event_id = 'shared'`,
    ).all();
    expect(results).toEqual([{ user_id: kept.userId, created_at: 10 }]);
  });
});
