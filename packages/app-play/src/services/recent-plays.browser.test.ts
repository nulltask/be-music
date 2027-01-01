import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { currentLibraryOwner, setLibraryOwner } from './library-owner.ts';
import {
  indexedDBRecentPlayStore as charts,
  RECENT_PLAYS_LIMIT,
  runRecentPlays,
  takeOverRecentPlays,
} from './recent-plays.ts';

const original = currentLibraryOwner();
const [guest, account] = [`account-${crypto.randomUUID()}`, `account-${crypto.randomUUID()}`];
const nameOf = (owner: string) => `be-music-recent-plays:${owner}`;
const databases = async () => (await indexedDB.databases()).map(({ name }) => name);
const save = async (owner: string, plays: readonly [id: string, playedAt: number][]) => {
  setLibraryOwner(owner);
  for (const [id, playedAt] of plays) await charts.save({ id, playedAt, title: `${id} of ${owner}` }, []);
};
const clear = () =>
  Promise.all(
    [guest, account].map(
      (owner) =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase(nameOf(owner)).onsuccess = resolve;
        }),
    ),
  );
beforeEach(clear);
afterEach(async () => {
  await clear();
  setLibraryOwner(original);
});

test('adds the charts a merged guest played lately to the account’s, the later play of each', async () => {
  await save(guest, [
    ['guest', 3],
    ['later', 9],
    ['earlier', 1],
  ]);
  await save(account, [
    ['own', 4],
    ['later', 2],
    ['earlier', 5],
  ]);
  await takeOverRecentPlays(guest);
  expect((await charts.readAll()).map(({ id, title }) => [id, title.endsWith(guest)])).toEqual([
    ['later', true],
    ['earlier', false],
    ['own', false],
    ['guest', true],
  ]);
  await expect.poll(databases).not.toContain(nameOf(guest));
});

test('keeps the newest of both', async () => {
  await save(guest, [['guest', 2]]);
  setLibraryOwner(account);
  await runRecentPlays('plays', 'readwrite', (store) => {
    for (let index = 0; index < RECENT_PLAYS_LIMIT; index++)
      store.put({ version: 0, id: `c${index}`, playedAt: index === 0 ? 1 : 10 + index, title: 'c' }, `c${index}`);
    return store.count();
  });
  await takeOverRecentPlays(guest);
  const ids = (await charts.readAll()).map(({ id }) => id);
  expect(ids).toHaveLength(RECENT_PLAYS_LIMIT);
  expect(ids).toContain('guest');
  expect(ids).not.toContain('c0');
});

test('makes no database for a guest without one', async () => {
  setLibraryOwner(account);
  await takeOverRecentPlays(guest);
  expect(await databases()).not.toContain(nameOf(guest));
});
