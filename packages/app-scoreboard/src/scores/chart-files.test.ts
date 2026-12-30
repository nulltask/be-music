import type { ChartHash, RegistryLibraryAPI } from '@be-music/registry-schema';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { claimAccount } from '../accounts.ts';
import { createApp } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import type { Env } from '../env.ts';
import { loadChartAliases } from '../pages/data.ts';
import { loadTableLevelCharts } from '../tables/progress.ts';
import { playFixtures, type Player } from '../test-support/plays.ts';
import { runMigration } from '../test-support/migrations.ts';
import { startTestBindings } from '../test-support/support.ts';
import { chartFileStatements, confirmByRegistry, RECHECK_FILE_MS } from './chart-files.ts';
import { mergeAccount } from '../merge-account.ts';

const NOW = Date.UTC(2026, 11, 28);
const SHA: ChartHash = { kind: 'sha256', hash: 'a'.repeat(64) };
const MD5: ChartHash = { kind: 'md5', hash: 'b'.repeat(32) };

let env: Env;
let dispose: () => Promise<void>;
let db: Database;
const app = createApp({ chartsetLookup: async () => undefined });
const fixtures = playFixtures(
  () => env,
  (path, init) => Promise.resolve(app.request(`http://localhost${path}`, init, env)),
);
let genuine: string;
let other: string;

beforeEach(async () => {
  ({ env, dispose } = await startTestBindings());
  db = openDatabase(env.DB);
  genuine = await fixtures.addChart('Genuine', 10, 'provisional');
  other = await fixtures.addChart('Other', 20, 'provisional');
  await env.DB.batch([
    env.DB.prepare("insert into difficulty_table (id, source_url, name, entry_count) values ('t', 'u', 'T', 1)"),
    env.DB.prepare(
      "insert into difficulty_table_entry (table_id, position, md5, sha256, level, title) values ('t', 0, ?, ?, '1', 'Entry')",
    ).bind(MD5.hash, SHA.hash),
  ]);
}, 60_000);
afterEach(async () => {
  await dispose();
});

const guest = () => fixtures.signIn();
async function member(): Promise<Player> {
  const player = await fixtures.signIn();
  await claimAccount(db, player.userId);
  return player;
}

async function claim(player: Player, chart: string, files: ChartHash[] = [SHA], at = NOW): Promise<void> {
  const [first, ...rest] = chartFileStatements(db, player.userId, chart, files, at);
  await db.batch([first!, ...rest]);
}

const known = () => loadChartAliases(db, genuine, undefined);
const chartOf = async (file: ChartHash) =>
  await env.DB.prepare(
    'select chart_fingerprint as chart, confirmed_by as by, confirmed_at as at from confirmed_chart_file where hash = ?',
  )
    .bind(file.hash)
    .first<{ chart: string; by: string; at: number }>();
const statusOf = (chart: string) =>
  env.DB.prepare('select status from chart where chart_fingerprint = ?').bind(chart).first<string>('status');
const entryFor = async (player: Player) =>
  (await loadTableLevelCharts(db, 't', '1', player.userId))[0]!.chartFingerprint;

function registry(answer: (hashes: ChartHash[]) => Promise<Record<string, string[]>>) {
  const chartFiles = vi.fn(answer);
  return { chartFiles, env: { REGISTRY: { chartFiles } as unknown as RegistryLibraryAPI } };
}

describe('a claimed chart file', () => {
  test('counts for its player alone until another player agrees', async () => {
    const [alice, bob, visitor] = [await member(), await member(), await member()];
    await claim(alice, genuine, [SHA, MD5]);
    expect(await chartOf(SHA)).toBeNull();
    expect(await known()).toEqual([]);
    expect(await statusOf(genuine)).toBe('provisional');
    expect(await loadChartAliases(db, genuine, alice.userId)).toEqual([MD5, SHA]);
    expect(await loadChartAliases(db, genuine, bob.userId)).toEqual([]);
    expect([await entryFor(alice), await entryFor(visitor)]).toEqual([genuine, null]);
    // The same player again is still one player.
    await claim(alice, genuine, [SHA, MD5]);
    expect(await chartOf(SHA)).toBeNull();

    await claim(bob, genuine, [SHA], NOW + 1);
    expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'players', at: NOW + 1 });
    expect(await known()).toEqual([SHA]);
    expect(await statusOf(genuine)).toBe('listed');
    expect(await entryFor(visitor)).toBe(genuine);
  });

  test('is not confirmed by guests, until they have an account', async () => {
    const [alice, carol, dave] = [await member(), await guest(), await guest()];
    for (const player of [alice, carol, dave]) await claim(player, genuine);
    expect(await chartOf(SHA)).toBeNull();
    expect(await entryFor(carol)).toBe(genuine);
    await claimAccount(db, carol.userId, NOW + 5);
    expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'players', at: NOW + 5 });
    expect(await statusOf(genuine)).toBe('listed');
  });

  test('goes to the chart most players say it is; an even split changes nothing', async () => {
    const players = await Promise.all(Array.from({ length: 5 }, member));
    await claim(players[0]!, other);
    await claim(players[1]!, other);
    expect(await chartOf(SHA)).toMatchObject({ chart: other });
    await claim(players[2]!, genuine);
    await claim(players[3]!, genuine);
    expect(await chartOf(SHA)).toMatchObject({ chart: other });
    await claim(players[4]!, genuine, [SHA], NOW + 9);
    expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'players', at: NOW + 9 });
  });

  test('is the latest chart a player reported it as', async () => {
    const [alice, bob] = [await member(), await member()];
    await claim(alice, other);
    await claim(alice, genuine);
    expect(await entryFor(alice)).toBe(genuine);
    await claim(bob, other);
    expect(await chartOf(SHA)).toBeNull();
  });

  test('moves with a merged account, whose own claims come first', async () => {
    const [alice, bob, carol] = [await member(), await member(), await guest()];
    await claim(alice, genuine);
    await claim(bob, other, [MD5]);
    await claim(carol, genuine, [SHA, MD5]);
    await mergeAccount(db, carol.userId, bob.userId);
    expect(await chartOf(SHA)).toMatchObject({ chart: genuine, by: 'players' });
    const { results } = await env.DB.prepare(
      'select user_id, kind, chart_fingerprint as chart from chart_file_claim where user_id in (?, ?) order by kind',
    )
      .bind(bob.userId, carol.userId)
      .all();
    expect(results).toEqual([
      { user_id: bob.userId, kind: 'md5', chart: other },
      { user_id: bob.userId, kind: 'sha256', chart: genuine },
    ]);
  });
});

describe('confirmByRegistry', () => {
  test('confirms the files the Registry has read, over the players', async () => {
    const [alice, bob, carol] = [await member(), await member(), await member()];
    await claim(alice, other);
    await claim(bob, other);
    await claim(carol, genuine);
    expect(await chartOf(SHA)).toMatchObject({ chart: other, by: 'players' });
    const { chartFiles, env: bound } = registry(async () => ({ [`sha256:${SHA.hash}`]: [genuine] }));
    expect(await confirmByRegistry(db, bound, NOW + 1)).toBe(1);
    expect(chartFiles).toHaveBeenCalledWith([SHA]);
    expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'registry', at: NOW + 1 });
    expect(await statusOf(genuine)).toBe('listed');
    // Settled: more claims change nothing.
    await claim(await member(), other);
    expect(await chartOf(SHA)).toMatchObject({ chart: genuine });
  });

  test('keeps the time of a file the players had right', async () => {
    await claim(await member(), genuine);
    await claim(await member(), genuine);
    const { env: bound } = registry(async () => ({ [`sha256:${SHA.hash}`]: [genuine] }));
    await confirmByRegistry(db, bound, NOW + 1);
    expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'registry', at: NOW });
  });

  test('confirms no hash that names several charts, none, or a chart nobody has played', async () => {
    await claim(await member(), genuine, [SHA, MD5]);
    const { chartFiles, env: bound } = registry(async () => ({
      [`sha256:${SHA.hash}`]: ['bmfp0:unplayed'],
      [`md5:${MD5.hash}`]: [genuine, other],
    }));
    expect(await confirmByRegistry(db, bound, NOW)).toBe(0);
    expect(await chartOf(SHA)).toBeNull();
    expect(await chartOf(MD5)).toBeNull();
    // The answer stands for a while.
    await confirmByRegistry(db, bound, NOW + RECHECK_FILE_MS);
    expect(chartFiles).toHaveBeenCalledTimes(1);
    await confirmByRegistry(db, bound, NOW + RECHECK_FILE_MS + 1);
    expect(chartFiles).toHaveBeenCalledTimes(2);
  });

  test('asks about one chart’s or one player’s files, and again later when the Registry cannot say', async () => {
    const [alice, bob] = [await member(), await member()];
    await claim(alice, genuine);
    await claim(alice, other, [MD5]);
    expect(await confirmByRegistry(db, {}, NOW)).toBe(0);
    const { chartFiles, env: bound } = registry(async () => ({}));
    await confirmByRegistry(db, bound, NOW, { chartFingerprint: other });
    expect(chartFiles.mock.calls).toEqual([[[MD5]]]);
    await confirmByRegistry(db, bound, NOW, { userId: bob.userId });
    expect(chartFiles).toHaveBeenCalledTimes(1);
    await confirmByRegistry(db, bound, NOW, { userId: alice.userId });
    expect(chartFiles.mock.calls[1]).toEqual([[SHA]]);
  });

  describe('about a file it confirmed', () => {
    /** Has the Registry confirm both files as `other`, by a player's claims, and returns that player. */
    async function confirmedAsOther(): Promise<Player> {
      const alice = await member();
      await claim(alice, other, [SHA, MD5]);
      const { env: bound } = registry(async () => answering([other]));
      expect(await confirmByRegistry(db, bound, NOW)).toBe(2);
      return alice;
    }
    const answering = (charts: string[]) => ({ [`sha256:${SHA.hash}`]: charts, [`md5:${MD5.hash}`]: charts });

    test('follows an answer that changed, with the table entries that name the file', async () => {
      const [alice, bob, visitor] = [await confirmedAsOther(), await member(), await member()];
      expect(await entryFor(visitor)).toBe(other);
      // The players' claims alone move nothing, however many agree.
      await claim(alice, genuine, [SHA, MD5], NOW + 1);
      await claim(bob, genuine, [SHA, MD5], NOW + 1);
      expect(await chartOf(SHA)).toEqual({ chart: other, by: 'registry', at: NOW });
      expect(await entryFor(visitor)).toBe(other);
      expect(await statusOf(genuine)).toBe('provisional');

      const { chartFiles, env: bound } = registry(async () => answering([genuine]));
      expect(await confirmByRegistry(db, bound, NOW + 2, { chartFingerprint: genuine })).toBe(2);
      expect(chartFiles).toHaveBeenCalledTimes(1);
      expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'registry', at: NOW + 2 });
      expect(await chartOf(MD5)).toEqual({ chart: genuine, by: 'registry', at: NOW + 2 });
      expect(await entryFor(visitor)).toBe(genuine);
      expect(await statusOf(genuine)).toBe('listed');
      expect(await loadChartAliases(db, other, undefined)).toEqual([]);
    });

    test.each([
      ['the same chart', () => [other]],
      ['no chart', () => []],
      ['several charts', () => [genuine, other]],
      ['a chart nobody has played', () => ['bmfp0:unplayed']],
    ])('keeps it when the answer is %s', async (_answer, charts) => {
      const [alice, visitor] = [await confirmedAsOther(), await member()];
      await claim(alice, genuine, [SHA, MD5]);
      const { chartFiles, env: bound } = registry(async () => answering(charts()));
      expect(await confirmByRegistry(db, bound, NOW + 1)).toBe(0);
      expect(chartFiles).toHaveBeenCalledTimes(1);
      expect(await chartOf(SHA)).toEqual({ chart: other, by: 'registry', at: NOW });
      expect(await chartOf(MD5)).toEqual({ chart: other, by: 'registry', at: NOW });
      expect(await entryFor(visitor)).toBe(other);
      expect(await statusOf(genuine)).toBe('provisional');
    });

    test('does not ask again while the claims agree', async () => {
      await confirmedAsOther();
      // This claim has never been asked about itself.
      await claim(await member(), other, [SHA, MD5]);
      const { chartFiles, env: bound } = registry(async () => answering([genuine]));
      expect(await confirmByRegistry(db, bound, NOW + 2 * RECHECK_FILE_MS)).toBe(0);
      expect(chartFiles).not.toHaveBeenCalled();
    });

    test('asks at once about a claim that disagrees, and then once in a while', async () => {
      const alice = await confirmedAsOther();
      const { chartFiles, env: bound } = registry(async () => answering([other]));
      await claim(alice, genuine);
      await confirmByRegistry(db, bound, NOW + 1);
      expect(chartFiles.mock.calls).toEqual([[[SHA]]]);
      // The same claim again does not bring the next question forward.
      await claim(alice, genuine);
      await confirmByRegistry(db, bound, NOW + 1 + RECHECK_FILE_MS);
      expect(chartFiles).toHaveBeenCalledTimes(1);
      await confirmByRegistry(db, bound, NOW + 2 + RECHECK_FILE_MS);
      expect(chartFiles).toHaveBeenCalledTimes(2);
      // Another player's claim does.
      await claim(await member(), genuine);
      await confirmByRegistry(db, bound, NOW + 3 + RECHECK_FILE_MS);
      expect(chartFiles).toHaveBeenCalledTimes(3);
    });
  });
});

test('the migration keeps the files two players with accounts reported', async () => {
  const [alice, bob, carol] = [await member(), await member(), await guest()];
  const solo = { kind: 'sha256' as const, hash: 'c'.repeat(64) };
  await fixtures.addPlay(alice, other, { ex: 1, at: 1, fileSha256: SHA.hash });
  await fixtures.addPlay(alice, genuine, { ex: 1, at: 2, fileSha256: SHA.hash });
  await fixtures.addPlay(bob, genuine, { ex: 1, fileSha256: SHA.hash });
  await fixtures.addPlay(alice, other, { ex: 1, fileSha256: solo.hash });
  await fixtures.addPlay(carol, other, { ex: 1, fileSha256: solo.hash });
  await env.DB.batch([
    env.DB.prepare('drop table chart_file_claim'),
    env.DB.prepare('drop table confirmed_chart_file'),
  ]);
  await runMigration(env.DB, '0030_chart_file_claims');
  expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'players', at: 0 });
  expect(await chartOf(solo)).toBeNull();
  expect(await loadChartAliases(db, other, carol.userId)).toEqual([solo]);
  expect(await loadChartAliases(db, other, alice.userId)).toEqual([solo]);
});
