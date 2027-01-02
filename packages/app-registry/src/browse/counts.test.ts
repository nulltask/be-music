import { afterAll, beforeAll, beforeEach, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import type { AppContext } from '../context.ts';
import { startTestBindings } from '../test-support/support.ts';
import { COUNTS_MAX_AGE_MS, refreshRegistryCounts, registryCounts } from './counts.ts';

let env: Env;
let dispose: () => Promise<void>;
let now = 0;
const background: (() => Promise<unknown>)[] = [];

const context = () =>
  ({
    env,
    get: () => ({
      now: () => now,
      runInBackground: (_c: AppContext, task: () => Promise<unknown>) => background.push(task),
    }),
  }) as unknown as AppContext;

const addCourse = (id: string) =>
  env.DB.prepare(
    `insert into courses (id, owner_publisher_id, slug, kind, name, visibility, state, search_text, created_at, updated_at)
     values (?1, 'p', ?1, 'grade', 'n', 'public', 'published', 'n', 1, 1)`,
  )
    .bind(id)
    .run();

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  await env.DB.prepare(
    `insert into publishers (id, kind, slug, display_name, status, created_at, updated_at)
     values ('p', 'artist', 'p', 'P', 'active', 1, 1)`,
  ).run();
}, 60_000);

afterAll(async () => dispose());

beforeEach(async () => {
  now = 1_000_000_000;
  background.length = 0;
  await env.DB.batch([env.DB.prepare('delete from registry_counts'), env.DB.prepare('delete from courses')]);
});

test('the first reader counts, and the next ones read what it stored', async () => {
  await addCourse('a');
  expect(await registryCounts(context())).toEqual({ tracks: 0, packages: 0, courses: 1, tables: 0, artists: 1 });
  await addCourse('b');
  now += COUNTS_MAX_AGE_MS - 1;
  expect((await registryCounts(context())).courses).toBe(1);
  expect(background).toHaveLength(0);
});

test('old counts are shown at once and counted again after the response', async () => {
  await registryCounts(context());
  await addCourse('a');
  now += COUNTS_MAX_AGE_MS;
  expect((await registryCounts(context())).courses).toBe(0);
  expect(background).toHaveLength(1);
  await background[0]!();
  expect((await registryCounts(context())).courses).toBe(1);
  expect(background).toHaveLength(1);
});

test('of several refreshes at once, one counts', async () => {
  await registryCounts(context());
  now += COUNTS_MAX_AGE_MS;
  await refreshRegistryCounts(env.DB, now);
  await addCourse('a');
  await refreshRegistryCounts(env.DB, now);
  expect((await registryCounts(context())).courses).toBe(0);
});
