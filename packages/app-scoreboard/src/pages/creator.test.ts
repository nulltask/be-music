import { test, expect, vi } from 'vite-plus/test';
import { insightsFixture } from '../test-support/insights.ts';
import type { RegistryLibraryBinding } from '../library.ts';

test('catalog charts use exact fingerprints and link only to public results', async () => {
  const { request, env, dispose, list, fingerprint } = await insightsFixture();
  try {
    const path = '/creators/artist/018bcfe5-6800-7000-8000-000000000010';
    for (const [lang, title, reload, back] of [
      ['en', 'Couldn’t load chart statistics', 'Reload', 'View community plays'],
      ['ja', '譜面統計を読み込めませんでした', '再読み込み', 'みんなのプレイを見る'],
    ] as const) {
      const response = await request(path + '?lang=' + lang + '&page=2');
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toContain('no-store');
      const html = await response.text();
      expect(html).toContain(title);
      expect(html).toContain(reload);
      expect(html).toContain(back);
      expect(html).toContain(path + '?lang=' + lang + '&amp;page=2');
      expect(html).toContain('/?lang=' + lang);
      expect(html).toMatch(/<details[^>]*>[^]*?HTTP 503[^]*?<\/details>/u);
      expect(html).not.toContain('<details open');
      expect(html).toContain('<footer');
    }
    const down = new Error('The Registry is down');
    env.REGISTRY = { chartStatsPage: async () => Promise.reject(down) } as unknown as RegistryLibraryBinding;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await request(path)).status).toBe(503);
    expect(log.mock.calls).toEqual([['The Registry did not answer for a creator page', down]]);
    log.mockRestore();
    env.REGISTRY = {
      chartStatsPage: async (_kind: string, _id: string, page: number) =>
        page === 1 ? { name: 'Test', total: 51, more: true, charts: [{ fingerprint, title: 'Track A' }] } : null,
    } as RegistryLibraryBinding;
    expect(await (await request(path)).text()).toContain('No public results');
    await list();
    const body = await (await request(path)).text();
    expect(body).toContain('/charts/' + encodeURIComponent(fingerprint));
    expect(body).toContain('?page=2');
    expect(body).toContain('0.0%');
    expect(body).toContain('title="0 / 1"');
    expect((await request(path + '?page=2')).status).toBe(404);
    expect((await request('/creators/draft/1')).status).toBe(404);
  } finally {
    await dispose();
  }
});
