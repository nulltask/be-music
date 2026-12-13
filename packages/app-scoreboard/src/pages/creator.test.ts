import { test, expect } from 'vite-plus/test';
import { insightsFixture } from '../test-support/insights.ts';
import type { RegistryLibraryBinding } from '../library.ts';

test('catalog charts use exact fingerprints and link only to public results', async () => {
  const { request, env, dispose, list, fingerprint } = await insightsFixture();
  try {
    const path = '/creators/artist/018bcfe5-6800-7000-8000-000000000010';
    expect((await request(path)).status).toBe(503);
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
