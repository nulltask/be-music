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
import { reassignScores } from './reassign.ts';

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
    await reassignScores(db, carol.userId, bob.userId);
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
    // Settled: more claims change nothing, and the Registry is not asked again.
    await claim(await member(), other);
    expect(await chartOf(SHA)).toMatchObject({ chart: genuine });
    expect(await confirmByRegistry(db, bound, NOW + 2 * RECHECK_FILE_MS)).toBe(0);
    expect(chartFiles).toHaveBeenCalledTimes(1);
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
    // What the Worker before it kept: the first chart each file was reported as, by anyone.
    env.DB.prepare("insert into chart_alias values ('sha256', ?, ?), ('sha256', ?, ?)").bind(
      SHA.hash,
      other,
      solo.hash,
      other,
    ),
  ]);
  await runMigration(env.DB, '0030_chart_file_claims');
  expect(await chartOf(SHA)).toEqual({ chart: genuine, by: 'players', at: 0 });
  expect(await chartOf(solo)).toBeNull();
  expect(await loadChartAliases(db, other, carol.userId)).toEqual([solo]);
  expect(await loadChartAliases(db, other, alice.userId)).toEqual([solo]);
});
