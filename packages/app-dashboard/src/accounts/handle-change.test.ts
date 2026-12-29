import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { readdir, readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { openDatabase, type Database } from './db/client.ts';
import {
  checkHandleAvailability,
  createProfile,
  FORMER_HANDLE_HOLD_MS,
  HANDLE_CHANGE_INTERVAL_MS,
  handleChangeOf,
  resolveFormerHandle,
  updateProfile,
} from './profiles.ts';
import { profile, user } from './schema.ts';

let db: Database;
let mf: Miniflare;
beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
    }),
  );
  const d1 = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const file of (await readdir(new URL('../../migrations/', import.meta.url))).sort()) {
    const sql = await readFile(new URL(`../../migrations/${file}`, import.meta.url), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint'))
      if (statement.trim()) await d1.prepare(statement).run();
  }
  db = openDatabase(d1);
});
afterAll(async () => {
  await mf.dispose();
});

const START = Date.UTC(2027, 0, 1);
const at = (ms: number) => new Date(START + ms);
const INTERVAL = HANDLE_CHANGE_INTERVAL_MS;

let accounts = 0;
/** An account with its generated handle, and what it can do with it `ms` after the start. */
async function account() {
  const id = `account-${(accounts += 1)}`;
  await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
  await createProfile(db, id, false);
  const handle = async () =>
    (await db.query.profile.findFirst({ where: eq(profile.userId, id), columns: { handle: true } }))!.handle;
  return {
    id,
    handle,
    generated: await handle(),
    rename: (next: string, ms: number, guest = false) =>
      updateProfile(db, id, { handle: next }, { now: at(ms), guest }),
    check: (next: string, ms: number, guest = false) => checkHandleAvailability(db, id, next, { now: at(ms), guest }),
    state: (ms: number) => handleChangeOf(db, id, at(ms)),
  };
}
const tooSoon = (ms: number) => ({
  ok: false,
  status: 403,
  error: 'handle-change-too-soon',
  nextChangeAt: at(ms).toISOString(),
});
const taken = { ok: false, status: 409, error: 'handle-taken' };

describe('how often a handle changes', () => {
  test('the first pick is free, and the next waits 30 days', async () => {
    const player = await account();
    expect(await player.state(0)).toEqual({});
    expect(await player.rename('first_pick', 0)).toEqual({ ok: true });
    expect(await player.state(1)).toEqual({ previousHandle: player.generated, nextChangeAt: at(INTERVAL) });
    expect(await player.rename('second_pick', INTERVAL - 1)).toEqual(tooSoon(INTERVAL));
    expect(await player.check('second_pick', INTERVAL - 1)).toEqual({ ok: false, reason: 'too-soon' });
    expect(await player.handle()).toBe('first_pick');

    expect(await player.state(INTERVAL)).toEqual({ previousHandle: player.generated });
    expect(await player.check('second_pick', INTERVAL)).toEqual({ ok: true, handle: 'second_pick' });
    expect(await player.rename('second_pick', INTERVAL)).toEqual({ ok: true });
  });

  test('going back to the previous handle needs no wait, and starts another one', async () => {
    const player = await account();
    await player.rename('there', 0);
    await player.rename('back_again', INTERVAL);
    expect(await player.check('there', INTERVAL + 1)).toEqual({ ok: true, handle: 'there' });
    // Only the last one: the handle before it is a change like any other.
    expect(await player.rename(player.generated, INTERVAL + 1)).toEqual(tooSoon(2 * INTERVAL));
    expect(await player.rename('there', INTERVAL + 1)).toEqual({ ok: true });
    expect(await player.rename('elsewhere', 2 * INTERVAL)).toEqual(tooSoon(2 * INTERVAL + 1));
    expect(await player.state(INTERVAL + 2)).toMatchObject({ previousHandle: 'back_again' });
  });

  test('a display name, or the same handle in another case, changes at any time', async () => {
    const player = await account();
    await player.rename('steady', 0);
    expect(await player.rename('Steady', 1)).toEqual({ ok: true });
    expect(await player.check('STEADY', 1)).toEqual({ ok: true, handle: 'steady' });
    expect(await updateProfile(db, player.id, { handle: 'steady', displayName: 'New' }, { now: at(1) })).toEqual({
      ok: true,
    });
  });

  test('a guest keeps its generated handle and may change the display name', async () => {
    const guest = await account();
    expect(await guest.rename('guest_pick', 0, true)).toEqual({ ok: false, status: 403, error: 'guest-handle' });
    expect(await guest.check('guest_pick', 0, true)).toEqual({ ok: false, reason: 'guest' });
    expect(await guest.check(guest.generated, 0, true)).toEqual({ ok: true, handle: guest.generated });
    expect(
      await updateProfile(db, guest.id, { handle: guest.generated, displayName: 'Guest' }, { guest: true }),
    ).toEqual({ ok: true });
  });
});

describe('who may take a former handle', () => {
  test('the last one stays reserved, however long ago its account left it', async () => {
    const owner = await account();
    const other = await account();
    await owner.rename('only_former', 0);
    await owner.rename('now_here', INTERVAL);
    const later = INTERVAL + 10 * FORMER_HANDLE_HOLD_MS;
    expect(await other.check('only_former', later)).toEqual({ ok: false, reason: 'taken' });
    expect(await other.rename('only_former', later)).toEqual(taken);
    expect(await owner.rename('only_former', later)).toEqual({ ok: true });
  });

  test('an earlier one is free 180 days after its account left it', async () => {
    const owner = await account();
    const other = await account();
    await owner.rename('released', 0);
    await owner.rename('second', INTERVAL);
    await owner.rename('third', 2 * INTERVAL);
    const release = INTERVAL + FORMER_HANDLE_HOLD_MS;
    expect(await other.rename('released', release - 1)).toEqual(taken);
    // Nobody has taken it, so its address still leads to the owner.
    expect(await resolveFormerHandle(db, 'released')).toBe('third');

    expect(await other.check('released', release)).toEqual({ ok: true, handle: 'released' });
    expect(await other.rename('released', release)).toEqual({ ok: true });
    expect(await resolveFormerHandle(db, 'released')).toBeUndefined();
    expect(await resolveFormerHandle(db, 'second')).toBe('third');
    expect(await owner.rename('released', release)).toEqual(taken);

    // The new holder leaves it in turn: now it is reserved for that account.
    expect(await other.rename('moved_on', release + INTERVAL)).toEqual({ ok: true });
    expect(await resolveFormerHandle(db, 'released')).toBe('moved_on');
    expect(await owner.rename('released', release + INTERVAL)).toEqual(taken);
  });
});
