import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { courseBody, courseRun, stageChart, submitCourse } from '../test-support/courses.ts';
import { claimAccount } from '../accounts.ts';
import { createApp } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import type { Env } from '../env.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from '../test-support/support.ts';
import { orderTableLevels, parseDifficultyTableData, parseDifficultyTableHeader } from './format.ts';
import { loadTableLevelCharts, loadTableProgress } from './progress.ts';
import { fetchDifficultyTable, refreshStaleDifficultyTable, TABLE_REFRESH_INTERVAL_MS } from './refresh.ts';

const MD5_A = 'a'.repeat(32);
const MD5_B = 'b'.repeat(32);
const MD5_C = 'c'.repeat(32);
const SHA_B = 'b'.repeat(64);

describe('parseDifficultyTableHeader', () => {
  test('reads the name, the symbol, the level order and the chart list’s URL', () => {
    const header = '﻿{"name":"Satellite","symbol":"sl","data_url":"score.json","level_order":[0,"1","1",12]}';
    expect(parseDifficultyTableHeader(header, 'https://tables.example/sl/header.json')).toEqual({
      name: 'Satellite',
      symbol: 'sl',
      dataURL: 'https://tables.example/sl/score.json',
      levelOrder: ['0', '1', '12'],
    });
  });

  test('names a table by its symbol, then its host, and needs a chart list', () => {
    const url = 'https://tables.example/header.json';
    expect(parseDifficultyTableHeader('{"symbol":"★","data_url":"/d.json"}', url)?.name).toBe('★');
    expect(parseDifficultyTableHeader('{"data_url":"/d.json"}', url)?.name).toBe('tables.example');
    expect(parseDifficultyTableHeader('{"name":"x"}', url)).toBeUndefined();
    expect(parseDifficultyTableHeader('<html></html>', url)).toBeUndefined();
    expect(parseDifficultyTableHeader('[]', url)).toBeUndefined();
  });
});

describe('parseDifficultyTableData', () => {
  test('keeps entries with a level and a file hash, lower-cased', () => {
    const data = JSON.stringify([
      { md5: MD5_A.toUpperCase(), level: 3, title: ' Song ', artist: 'Artist' },
      { sha256: SHA_B, md5: 'not a hash', level: '12' },
      { md5: MD5_C },
      { level: '1', title: 'no hash' },
      'junk',
    ]);
    expect(parseDifficultyTableData(data)).toEqual([
      { md5: MD5_A, sha256: null, level: '3', title: 'Song', artist: 'Artist' },
      { md5: null, sha256: SHA_B, level: '12', title: '', artist: '' },
    ]);
    expect(parseDifficultyTableData('{}')).toBeUndefined();
    expect(parseDifficultyTableData('not json')).toBeUndefined();
  });
});

describe('orderTableLevels', () => {
  test('puts the header’s order first and keeps the levels it leaves out', () => {
    expect(orderTableLevels(['0', '1', '2', '99'], ['2', '?', '0', '2'])).toEqual(['0', '2', '?']);
    expect(orderTableLevels([], ['b', 'a'])).toEqual(['b', 'a']);
  });
});

/** A site serving one table: its page, its header and its chart list. */
function tableSite(data: unknown, header: Record<string, unknown> = {}) {
  const urls: string[] = [];
  const fetcher = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/table.html')) return new Response('<meta name="bmstable" content="header.json">');
    if (url.endsWith('/header.json'))
      return Response.json({
        name: 'Test Table',
        symbol: 't',
        data_url: 'data.json',
        level_order: ['1', '2'],
        ...header,
      });
    if (url.endsWith('/data.json')) return Response.json(data);
    return new Response('', { status: 404 });
  }) as typeof fetch;
  return { urls, fetcher };
}

describe('fetchDifficultyTable', () => {
  test('rejects an unreadable chart list and measures the stream in bytes', async () => {
    const url = 'https://tables.example/table.html';
    await expect(fetchDifficultyTable(tableSite([{ level: 1 }]).fetcher, url)).rejects.toThrow('chart list');
    const oversized = (async () => new Response('あ'.repeat(3 * 1024 * 1024))) as typeof fetch;
    await expect(fetchDifficultyTable(oversized, url)).rejects.toThrow('byte limit');
  });

  test('follows the page’s bmstable meta to the header and its chart list', async () => {
    const site = tableSite([{ md5: MD5_A, level: '1', title: 'One' }]);
    const table = await fetchDifficultyTable(site.fetcher, 'https://tables.example/t/table.html');
    expect(table.header.name).toBe('Test Table');
    expect(table.charts).toHaveLength(1);
    expect(site.urls).toEqual([
      'https://tables.example/t/table.html',
      'https://tables.example/t/header.json',
      'https://tables.example/t/data.json',
    ]);
    await expect(fetchDifficultyTable(site.fetcher, 'https://tables.example/t/missing')).rejects.toThrow('404');
  });
});

describe('difficulty tables in the database', () => {
  let env: Env;
  let dispose: () => Promise<void>;
  let db: Database;
  const app = createApp({ chartsetLookup: async () => undefined });
  const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
    Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
  const sources = [
    { id: 'first', url: 'https://tables.example/first/table.html' },
    { id: 'second', url: 'https://tables.example/second/table.html' },
  ];
  const easy = makeChart(['#00111:0101010101010101', '#00211:01010000']);
  const hard = makeChart(['#00112:0101010101010101', '#00212:01010000']);
  let player: { cookie: string; handle: string; userId: string };

  async function submit(cookie: string, chart: TestChart, hits: number) {
    const response = await fetchApp('/api/v0/scores', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'be-music-client': 'be-music-web/0.5.0 (engine 0.8.0; build test)',
        cookie,
        origin: ORIGIN,
      },
      body: submissionBody(makeReplay(chart, { noteCount: 10, hits }), chart.playDocument, chart.chartDocument),
    });
    expect(response.status).toBe(201);
  }

  const alias = (kind: 'md5' | 'sha256', hash: string, chart: TestChart) =>
    env.DB.prepare("insert into confirmed_chart_file values (?, ?, ?, 'players', 0)")
      .bind(kind, hash, chart.chartFingerprint)
      .run();

  const statusOf = async (chart: TestChart) =>
    (
      await env.DB.prepare('select status from chart where chart_fingerprint = ?')
        .bind(chart.chartFingerprint)
        .first<{ status: string }>()
    )?.status;

  beforeAll(async () => {
    ({ env, dispose } = await startTestBindings());
    db = openDatabase(env.DB);
    const cookie = await signInAnonymously(fetchApp);
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
    const session = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
      user: { id: string };
    };
    player = { cookie, handle: me.handle, userId: session.user.id };
    await submit(cookie, easy, 10);
    await submit(cookie, hard, 3);
    await alias('md5', MD5_A, easy);
    await alias('sha256', SHA_B, hard);
  });

  afterAll(async () => {
    await dispose();
  });

  const data = [
    { md5: MD5_A, level: '1', title: 'Easy one', artist: 'A' },
    { md5: MD5_C, level: '1', title: 'Nobody played', artist: 'C' },
    // The SHA-256 names the chart; the MD5 beside it is not known to the Scoreboard.
    { md5: MD5_B, sha256: SHA_B, level: '2', title: 'Hard one', artist: 'B' },
    { md5: 'd'.repeat(32), level: 'extra', title: 'Off the order', artist: 'D' },
  ];

  test('reads one stale table a run, and lists the charts it names', async () => {
    expect(await statusOf(easy)).toBe('provisional');
    const site = tableSite(data);
    const now = 1_800_000_000_000;
    expect(await refreshStaleDifficultyTable(db, site.fetcher, now, sources)).toBe('first');
    expect(await refreshStaleDifficultyTable(db, site.fetcher, now + 1, sources)).toBe('second');
    // Both are fresh now; the first is due again a day after it was read.
    expect(await refreshStaleDifficultyTable(db, site.fetcher, now + 2, sources)).toBeUndefined();
    expect(await refreshStaleDifficultyTable(db, site.fetcher, now + TABLE_REFRESH_INTERVAL_MS, sources)).toBe('first');
    expect(await statusOf(easy)).toBe('listed');
    expect(await statusOf(hard)).toBe('listed');
    const tables = (await (await fetchApp('/api/v0/tables')).json()) as { tables: Array<{ id: string }> };
    expect(tables.tables.map((table) => table.id)).toEqual(['first', 'second']);
  });

  test('a table that cannot be read keeps its entries and says why', async () => {
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    const later = 1_800_000_000_000 + 3 * TABLE_REFRESH_INTERVAL_MS;
    expect(await refreshStaleDifficultyTable(db, down, later, sources)).toBe('second');
    const row = await env.DB.prepare('select entry_count, error, checked_at from difficulty_table where id = ?')
      .bind('second')
      .first<{ entry_count: number; error: string; checked_at: number }>();
    expect(row).toMatchObject({ entry_count: 4, checked_at: later });
    expect(row?.error).toContain('503');
  });

  test('counts a player’s lamps per level under each ruleset, in the table’s order', async () => {
    const progress = await loadTableProgress(db, 'first', player.userId);
    expect(progress?.table).toMatchObject({ id: 'first', name: 'Test Table', symbol: 't', entryCount: 4 });
    expect(progress?.levels.map((level) => [level.level, level.charts])).toEqual([
      ['1', 2],
      ['2', 1],
      ['extra', 1],
    ]);
    const [one, two, extra] = progress!.levels;
    for (const ruleset of ['lr2', 'beatoraja'] as const) {
      expect(one!.rulesets[ruleset].played).toBe(1);
      expect(one!.rulesets[ruleset].lamps).toHaveLength(1);
      expect(two!.rulesets[ruleset].played).toBe(1);
      expect(extra!.rulesets[ruleset]).toEqual({ played: 0, lamps: [] });
    }
    // A full run and a failed one hold different lamps.
    expect(one!.rulesets.lr2.lamps[0]!.lamp).not.toBe(two!.rulesets.lr2.lamps[0]!.lamp);
    expect(await loadTableProgress(db, 'nothing', player.userId)).toBeUndefined();
  });

  test('lists a level’s charts with the player’s lamps, known to the Scoreboard or not', async () => {
    const charts = await loadTableLevelCharts(db, 'first', '1', player.userId);
    expect(charts.map((chart) => [chart.title, chart.chartFingerprint])).toEqual([
      ['Easy one', easy.chartFingerprint],
      ['Nobody played', null],
    ]);
    expect(Object.keys(charts[0]!.lamps).sort()).toEqual(expect.arrayContaining(['beatoraja', 'lr2']));
    expect(charts[1]!.lamps).toEqual({});
  });

  test('the API and the pages show the progress', async () => {
    const api = await fetchApp(`/api/v0/players/${player.handle}/tables/first`);
    expect(api.status).toBe(200);
    expect(await api.json()).toMatchObject({ handle: player.handle, table: { id: 'first' } });
    expect((await fetchApp(`/api/v0/players/${player.handle}/tables/nothing`)).status).toBe(404);
    expect((await fetchApp('/api/v0/players/nobody_here/tables/first')).status).toBe(404);

    const path = `/players/${player.handle}`;
    const hidden = await fetchApp(path);
    expect(hidden.status).toBe(200);
    expect(await hidden.text()).not.toContain(`${path}/tables/`);
    expect((await fetchApp(`${path}/tables/first`)).status).toBe(404);
    const withTables = (url: string) => app.request(ORIGIN + url, undefined, { ...env, SHOW_TABLE_PROGRESS: 'true' });
    const profile = await (await withTables(path)).text();
    expect(profile).toContain(`/players/${player.handle}/tables/first`);
    const page = await withTables(`${path}/tables/first?level=1`);
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(body).toContain('Easy one');
    expect(body).toContain('Nobody played');
    expect(body).not.toContain('Hard one');
    expect((await withTables(`${path}/tables/nothing`)).status).toBe(404);
  });

  test('a chart a table names is listed with its first play', async () => {
    const fresh = makeChart(['#00113:0101010101010101', '#00213:01010000']);
    await submit(player.cookie, fresh, 5);
    expect(await statusOf(fresh)).toBe('provisional');
    await alias('md5', MD5_C, fresh);
    await submit(player.cookie, fresh, 6);
    expect(await statusOf(fresh)).toBe('listed');
  });

  test('uses the SHA-256 match alone on refresh and submission, including course stages', async () => {
    const wrong = makeChart(['#00114:0101010101010101', '#00214:01010000']);
    await submit(player.cookie, wrong, 4);
    const md5 = 'e'.repeat(32);
    const stageMD5 = 'f'.repeat(32);
    await alias('md5', md5, wrong);
    const site = tableSite([
      { md5, sha256: SHA_B, level: 1 },
      { md5: stageMD5, level: 2 },
    ]);
    await refreshStaleDifficultyTable(db, site.fetcher, 1_800_000_000_000, [{ id: 'conflict', url: sources[0]!.url }]);
    expect(await statusOf(wrong)).toBe('provisional');
    await submit(player.cookie, wrong, 5);
    expect(await statusOf(wrong)).toBe('provisional');
    expect(await loadTableLevelCharts(db, 'conflict', '1', player.userId)).toMatchObject([
      { chartFingerprint: hard.chartFingerprint },
    ]);
    const stage = stageChart('15');
    // One player's word names the entry for nobody else; two players who are not guests list the chart.
    for (const [hits, status] of [
      [10, 'provisional'],
      [9, 'listed'],
    ] as const) {
      const log = courseRun([stage], [hits], {
        tamper(replay) {
          replay.chart.md5 = stageMD5;
        },
      });
      const cookie = await signInAnonymously(fetchApp);
      const session = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
        user: { id: string };
      };
      await claimAccount(db, session.user.id);
      expect((await submitCourse(fetchApp, cookie, courseBody(log, [stage]))).status).toBe(201);
      expect(await statusOf(stage)).toBe(status);
    }
  });
});
