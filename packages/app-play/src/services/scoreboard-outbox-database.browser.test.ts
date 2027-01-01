import { beforeEach, expect, test } from 'vite-plus/test';
import type { OutboxEntry, OutboxPlace } from '../scoreboard-outbox.ts';
import { createIndexedDBOutboxStore, moveOutbox, OUTBOX_DB_NAME } from './scoreboard-outbox-database.ts';

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const entry = (owner: string, exScore?: number): OutboxEntry => ({
  version: 0,
  kind: 'play',
  submission: { replay: { exScore } } as never,
  owner,
  ...(exScore === undefined ? {} : { standing: { chartFingerprint: 'chart', ruleset: 'lr2', board: 'main', exScore } }),
});
const PLACE: OutboxPlace = ['account-a', 'lr2', 'main', 'chart'];

beforeEach(async () => {
  await settled(indexedDB.deleteDatabase(OUTBOX_DB_NAME));
});

test('finds the plays that wait at a place', async () => {
  const store = createIndexedDBOutboxStore();
  await store.write('1', entry('account-a', 200));
  await store.write('2', entry('account-b', 300));
  await store.write('3', entry('account-a'));
  expect(await store.waitingAt(PLACE)).toEqual([entry('account-a', 200)]);
  await store.remove('1');
  expect(await store.waitingAt(PLACE)).toEqual([]);
  expect(await store.ids()).toEqual(['2', '3']);
});

test('keeps the best of what is raised, by place', async () => {
  const store = createIndexedDBOutboxStore();
  expect(await store.best(PLACE)).toBeUndefined();
  await Promise.all([200, 250, 150].map((exScore) => store.raiseBest(PLACE, exScore)));
  expect(await store.best(PLACE)).toBe(250);
  expect(await store.best(['account-b', 'lr2', 'main', 'chart'])).toBeUndefined();
});

test('keeps the plays of the first version of the database', async () => {
  const open = indexedDB.open(OUTBOX_DB_NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore('plays').put(entry('account-a'), '1');
  (await settled(open)).close();

  const store = createIndexedDBOutboxStore();
  expect(await store.read('1')).toEqual(entry('account-a'));
  await store.write('2', entry('account-a', 200));
  expect(await store.waitingAt(PLACE)).toHaveLength(1);
  await store.raiseBest(PLACE, 200);
  expect(await store.best(PLACE)).toBe(200);
});

test("makes a merged guest's plays and bests the account's, once", async () => {
  const store = createIndexedDBOutboxStore();
  await store.write('1', { ...entry('account-g', 300), addedLater: true } as OutboxEntry);
  await store.write('2', entry('account-gg', 400));
  await store.write('3', entry('account-a', 200));
  const at = (owner: string, chart = 'chart'): OutboxPlace => [owner, 'lr2', 'main', chart];
  await store.raiseBest(at('account-g'), 250);
  await store.raiseBest(at('account-g', 'other'), 100);
  await store.raiseBest(at('account-g', 'third'), 70);
  await store.raiseBest(at('account-gg'), 900);
  await store.raiseBest(PLACE, 150);
  await store.raiseBest(at('account-a', 'other'), 120);

  for (let visit = 0; visit < 2; visit++) {
    await moveOutbox('account-g', 'account-a');
    expect(await store.read('1')).toEqual({ ...entry('account-a', 300), addedLater: true });
    expect(await store.read('2')).toEqual(entry('account-gg', 400));
    expect(await store.waitingAt(PLACE)).toHaveLength(2);
    expect(await Promise.all(['chart', 'other', 'third'].map((chart) => store.best(at('account-a', chart))))).toEqual([
      250, 120, 70,
    ]);
    expect(await store.best(at('account-g'))).toBeUndefined();
    expect(await store.best(at('account-gg'))).toBe(900);
  }
});
