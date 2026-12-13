import { expect, test } from 'vite-plus/test';
import { insightsFixture } from './test-support/insights.ts';
import { loadReplayStats } from './replay-stats.ts';

test('only listed charts expose ranked results and survival failure positions', async () => {
  const { env, db, request, dispose, fingerprint, list } = await insightsFixture();
  try {
    const stats = async () => (await loadReplayStats(db, [fingerprint])).get(fingerprint);
    expect(await stats()).toBeUndefined();
    await list();
    const row = (await stats())![0]!;
    expect(row).toMatchObject({ ruleset: 'lr2', plays: 1, players: 1, clears: 0 });
    expect(row.failures).toHaveLength(10);
    expect(row.failures.reduce((a, b) => a + b)).toBe(1);
    // The fifth note at 3.0 s misses at 3.2 s. The last note is at 4.5 s, so the failure falls in 70–80%.
    expect(row.failures[7]).toBe(1);
    expect(await (await request('/charts/' + fingerprint + '?lang=ja')).text()).toContain('リプレイ統計');
    await env.DB.prepare("update score_result set judges=?,clear_lamp=4 where ruleset='lr2'")
      .bind(JSON.stringify({ fast: 3, slow: 1 }))
      .run();
    expect((await stats())![0]).toMatchObject({ fast: 3, slow: 1, clears: 1 });
    for (const [lamp, expected] of [
      [0, 0],
      [1, 0],
      [2, 1],
      [10, 1],
      [999, 0],
    ] as const) {
      await env.DB.prepare("update score_result set clear_lamp=? where ruleset='lr2'").bind(lamp).run();
      expect((await stats())![0]!.clears).toBe(expected);
    }
    for (const change of ['hidden=1', 'hidden=0, assisted=1', "assisted=0, unranked='tempo'"]) {
      await env.DB.prepare('update score set ' + change).run();
      expect(await stats()).toBeUndefined();
    }
    await env.DB.prepare('update score set unranked=null').run();
    await env.DB.prepare("update score_result set outcome='truncated'").run();
    expect(await stats()).toBeUndefined();
  } finally {
    await dispose();
  }
});
