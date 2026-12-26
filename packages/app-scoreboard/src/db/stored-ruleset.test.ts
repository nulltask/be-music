import { clearLampRank, LEGACY_DX_RULESET_ID, renameLegacyRuleset } from '@be-music/player-engine/ruleset';
import { eq } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from '../app.ts';
import type { Env } from '../env.ts';
import { loadPlayerStats } from '../pages/stats.ts';
import { loadReplayStats } from '../replay-stats.ts';
import { loadTableLevelCharts, loadTableProgress } from '../tables/progress.ts';
import { playFixtures, type Player } from '../test-support/plays.ts';
import { ORIGIN, startTestBindings } from '../test-support/support.ts';
import { openDatabase } from './client.ts';
import { bestScore, courseScore, score, scoreResult } from './schema.ts';
import { storedLaneOption, storedRuleset } from './stored-ruleset.ts';

describe('storedRuleset', () => {
  test('stores DX Mode under its earlier id, alone or before the rest of a value, and nothing else changed', () => {
    for (const [value, stored] of [
      ['dx', LEGACY_DX_RULESET_ID],
      ['dx/0', `${LEGACY_DX_RULESET_ID}/0`],
      ['dx:EX-HARD', `${LEGACY_DX_RULESET_ID}:EX-HARD`],
    ] as const) {
      expect(storedRuleset(value)).toBe(stored);
      expect(renameLegacyRuleset(stored)).toBe(value);
    }
    for (const value of ['lr2', 'beatoraja/0', 'plugout', 'HARD', 'lr2:HARD', 'dxx', '']) {
      expect(storedRuleset(value)).toBe(value);
    }
  });

  test('shows a lane arrangement stored before the rename as one stored today', () => {
    expect(storedLaneOption(`${LEGACY_DX_RULESET_ID}:M-RAN / ${LEGACY_DX_RULESET_ID}:RANDOM FLIP`)).toBe(
      'DX:M-RAN / DX:RANDOM FLIP',
    );
    expect(storedLaneOption('LR2:S-RANDOM')).toBe('LR2:S-RANDOM');
  });

  test('leaves the columns plain text, so the schema needs no migration', () => {
    const typeOf = (table: Parameters<typeof getTableConfig>[0], name: string) =>
      getTableConfig(table)
        .columns.find((column) => column.name === name)
        ?.getSQLType();
    for (const name of ['played_ruleset', 'gauge', 'lane_option']) expect(typeOf(score, name)).toBe('text');
    for (const name of ['ruleset', 'ruleset_revision']) expect(typeOf(scoreResult, name)).toBe('text');
    expect(typeOf(bestScore, 'ruleset')).toBe('text');
    expect(typeOf(courseScore, 'gauge')).toBe('text');
  });
});

describe('reading plays stored under DX Mode', () => {
  let env: Env;
  let dispose: () => Promise<void>;
  let me: Player;
  let rival: Player;
  let shared: string;
  const app = createApp({ chartsetLookup: async () => undefined, now: () => 10_000 });
  const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
    Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
  const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

  beforeAll(async () => {
    ({ env, dispose } = await startTestBindings());
    [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    shared = await addChart('shared', 100);
    const near = await addChart('near', 100);
    // The same plays under both rulesets, on gauges with the same border.
    for (const ruleset of ['lr2', 'dx']) {
      await addPlay(me, shared, { ex: 90, at: 900, ruleset });
      await addPlay(me, shared, { ex: 100, lamp: 'EASY', at: 1000, ruleset });
      await addPlay(rival, shared, { ex: 150, lamp: 'HARD', at: 2000, ruleset });
      await addPlay(me, near, {
        ex: 100,
        at: 3000,
        ruleset,
        gaugePick: 'beatoraja:ASSIST-EASY',
        gaugeType: 'ASSIST-EASY',
        gaugeFinal: 54,
      });
    }
    await env.DB.batch([
      env.DB.prepare("insert into difficulty_table (id, name, source_url) values ('t', 'T', 'https://t.example/')"),
      env.DB.prepare("insert into difficulty_table_entry (table_id, position, md5, level) values ('t', 0, 'm', '1')"),
      env.DB.prepare("insert into chart_alias (kind, hash, chart_fingerprint) values ('md5', 'm', ?)").bind(shared),
    ]);
  }, 60_000);
  afterAll(async () => {
    await dispose();
  });

  /** An answer under one ruleset, without what names the ruleset or one of its plays. */
  const read = async (path: string, ruleset: string, body?: object) => {
    const response = await fetchApp(path.replace('RULESET', ruleset), {
      headers: { cookie: me.cookie, 'content-type': 'application/json', origin: ORIGIN },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify({ ruleset, ...body }) }),
    });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    return text.replaceAll(/score-\d+/g, 'score').replaceAll(`"${ruleset}"`, '"ruleset"');
  };

  test('every list answers for DX Mode what it answers for LR2', async () => {
    const chart = `/api/v0/charts/${encodeURIComponent(shared)}`;
    for (const path of [
      `${chart}/scoreboard?ruleset=RULESET&anonymous=1`,
      `${chart}/scoreboard?ruleset=RULESET&anonymous=1&played=1`,
      `${chart}/scoreboard/me?ruleset=RULESET`,
      `${chart}/opponents?ruleset=RULESET`,
      '/api/v0/me/near?ruleset=RULESET',
      '/api/v0/me/overtaken?ruleset=RULESET',
      `/api/v0/me/rivals/${rival.handle}/charts?ruleset=RULESET&view=behind`,
    ]) {
      const dx = await read(path, 'dx');
      expect(dx, path).toMatch(/shared|near|score/);
      expect(dx, path).toBe(await read(path, 'lr2'));
      // A client from before the rename asks for the same list.
      expect(await read(path, LEGACY_DX_RULESET_ID), path).toBe(
        dx.replaceAll('"ruleset"', '"dx"').replaceAll('"dx":', '"ruleset":'),
      );
    }
    const summaries = await read('/api/v0/charts/summaries', 'dx', { chartFingerprints: [shared] });
    expect(summaries).toContain('"players":');
    expect(summaries).toBe(await read('/api/v0/charts/summaries', 'lr2', { chartFingerprints: [shared] }));
  });

  test('the typed columns and the statistics read the id of today', async () => {
    const db = openDatabase(env.DB);
    const raw = await env.DB.prepare('select distinct ruleset from best_score order by ruleset').all();
    expect(raw.results).toEqual([{ ruleset: LEGACY_DX_RULESET_ID }, { ruleset: 'lr2' }]);
    const stored = await db.select().from(bestScore).where(eq(bestScore.ruleset, 'dx'));
    expect(stored.map((row) => row.ruleset)).toEqual(['dx', 'dx', 'dx']);
    const stats = await loadPlayerStats(db, me.userId, 'dx');
    expect(stats.playsByRuleset).toEqual([
      { ruleset: 'dx', count: 3 },
      { ruleset: 'lr2', count: 3 },
    ]);
    const replayStats = (await loadReplayStats(db, [shared])).get(shared);
    expect(replayStats?.map((row) => [row.ruleset, row.plays])).toEqual([
      ['lr2', 3],
      ['dx', 3],
    ]);
    const [level] = (await loadTableProgress(db, 't', me.userId))!.levels;
    expect(level!.rulesets.dx).toEqual({ played: 1, lamps: [{ lamp: clearLampRank('EASY'), count: 1 }] });
    const [entry] = await loadTableLevelCharts(db, 't', '1', me.userId);
    expect(entry!.lamps).toEqual({ lr2: clearLampRank('EASY'), dx: clearLampRank('EASY') });
  });
});
