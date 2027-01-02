import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import { startTestBindings } from '../test-support/support.ts';
import { ChangeRecord, changeStatements, NextChange, runChange } from './change.ts';
import { auditEvents, outbox } from './schema.ts';

let DB: D1Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const bindings = await startTestBindings();
  DB = bindings.env.DB;
  dispose = bindings.dispose;
  await DB.prepare('create table steps (id text primary key, n integer not null)').run();
}, 30000);
afterAll(() => dispose());
beforeEach(async () => {
  await DB.batch([
    DB.prepare('delete from steps'),
    DB.prepare('delete from audit_events'),
    DB.prepare(`insert into steps (id, n) values ('a', 0), ('b', 0), ('c', 0)`),
  ]);
});

const move = (id: string, from: number) =>
  DB.prepare('update steps set n = n + 1 where id = ? and n = ?').bind(id, from);
const always = (id: string) => DB.prepare('update steps set n = n + 100 where id = ?').bind(id);
const record = (id: string) =>
  ChangeRecord.insert(DB, auditEvents, {
    id,
    actorSub: 'ann',
    action: 'move',
    targetId: 't',
    requestId: 'r',
    createdAt: 5,
  });
const next = (id: string, from: number, ...records: ChangeRecord[]) =>
  new NextChange(DB, 'update steps set n = n + 1 where id = ? and n = ?', [id, from], { records });
const steps = async () =>
  Object.fromEntries(
    (await DB.prepare('select id, n from steps order by id').all<{ id: string; n: number }>()).results.map((row) => [
      row.id,
      row.n,
    ]),
  );
const recorded = async () =>
  (await DB.prepare('select id from audit_events order by id').all<{ id: string }>()).results.map((row) => row.id);

describe('runChange', () => {
  test('writes every record and the next change with a change that was made', async () => {
    const made = await runChange(DB, {
      before: [always('c')],
      change: move('a', 0),
      records: [record('1'), record('2'), record('3')],
      next: next('b', 0, record('4')),
      after: [always('c')],
    });
    expect(made).toBe(true);
    expect(await steps()).toEqual({ a: 1, b: 1, c: 200 });
    expect(await recorded()).toEqual(['1', '2', '3', '4']);
  });

  test('writes none of them with a change that found nothing, whatever the statements around it changed', async () => {
    const made = await runChange(DB, {
      before: [always('c')],
      change: move('a', 7),
      records: [record('1')],
      next: next('b', 0, record('2')),
      after: [always('c')],
    });
    expect(made).toBe(false);
    expect(await steps()).toEqual({ a: 0, b: 0, c: 200 });
    expect(await recorded()).toEqual([]);
  });

  test('keeps the records of the change where the next one finds nothing', async () => {
    const made = await runChange(DB, {
      change: move('a', 0),
      records: [record('1')],
      next: next('b', 7, record('2')),
    });
    expect(made).toBe(true);
    expect(await steps()).toEqual({ a: 1, b: 0, c: 0 });
    expect(await recorded()).toEqual(['1']);
  });
});

test('a notice is stored with the change alone, and never stands between it and a next one', async () => {
  const notice = (key: string) => ({ kind: 'k', groupKey: key, item: { key }, recipients: 'ann', now: 5 });
  await runChange(DB, { change: move('a', 7), records: [record('1')], notice: notice('not made') });
  await runChange(DB, { change: move('a', 0), records: [record('2')], notice: notice('made') });
  await runChange(DB, {
    change: move('a', 1),
    next: new NextChange(DB, 'update steps set n = n + 1 where id = ? and n = ?', ['b', 0], { notice: notice('next') }),
  });
  const { results } = await DB.prepare('select group_key from notification order by group_key').all();
  expect(results).toEqual([{ group_key: 'made' }, { group_key: 'next' }]);
  expect(() => changeStatements(DB, { change: move('a', 0), next: next('b', 0), notice: notice('x') })).toThrow(
    TypeError,
  );
});

test('changeStatements keep two changes of one batch apart', async () => {
  await DB.batch([
    ...changeStatements(DB, { change: move('a', 7), records: [record('1')] }),
    ...changeStatements(DB, { change: move('b', 0), records: [record('2')] }),
  ]);
  expect(await recorded()).toEqual(['2']);
});

test('a record takes the column names and the defaults from the schema', async () => {
  await runChange(DB, {
    change: move('a', 0),
    records: [
      ChangeRecord.insert(DB, outbox, {
        id: 'event',
        eventType: 'track.renamed',
        payloadJSON: '{}',
        nextAttemptAt: 3,
        createdAt: 4,
      }),
      ChangeRecord.select(
        DB,
        `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at)
         select ?, 'ann', null, 'move', id, 'r', n from steps where id = ?`,
        'selected',
        'a',
      ),
    ],
  });
  expect(await DB.prepare(`select * from outbox where id = 'event'`).first()).toEqual({
    id: 'event',
    event_type: 'track.renamed',
    payload_json: '{}',
    status: 'pending',
    attempts: 0,
    next_attempt_at: 3,
    created_at: 4,
  });
  expect(await DB.prepare(`select target_id, created_at, detail_json from audit_events`).first()).toEqual({
    target_id: 'a',
    created_at: 1,
    detail_json: '{}',
  });
});

test('no other file writes the condition, which holds only right after its statement', async () => {
  const root = join(import.meta.dirname, '..');
  const files = (await readdir(root, { recursive: true })).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.generated.ts'),
  );
  expect(files.length).toBeGreaterThan(100);
  const writing = [];
  for (const name of files)
    if (/\bchanges\(\)/.test(await readFile(join(root, name), 'utf8'))) writing.push(name.replaceAll('\\', '/'));
  expect(writing).toEqual(['db/change.ts']);
});
