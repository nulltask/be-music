import type { RegistryLibraryAPI } from '@be-music/registry-schema';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { listedChartSummaries, listedChartsets } from './registry-reads.ts';
import { insightsFixture } from './test-support/insights.ts';

let fixture: Awaited<ReturnType<typeof insightsFixture>>;

beforeAll(async () => {
  fixture = await insightsFixture();
}, 60_000);

afterAll(async () => {
  await fixture.dispose();
});

const registry = (methods: Partial<RegistryLibraryAPI>): RegistryLibraryAPI => ({
  subscriptions: async () => ({ ok: true, value: [] }),
  subscribe: async () => ({ ok: false, status: 503, code: 'registry-unavailable', detail: '' }),
  unsubscribe: async () => ({ ok: true, value: null }),
  ...methods,
});

describe('What the Registry reads from the Scoreboard', () => {
  test('answers the chartset and play counts of listed charts only', async () => {
    const { env, fingerprint, list } = fixture;
    await env.DB.prepare(
      "insert into chartset (id, title, created_at, updated_at) values ('5', 'Fixture Work', 0, 0)",
    ).run();
    await env.DB.prepare("update chart set chartset_id = '5' where chart_fingerprint = ?").bind(fingerprint).run();

    // A provisional chart's work is not public yet; its page is, with no ranked plays counted.
    expect(await listedChartsets(env.DB, [fingerprint])).toEqual({});
    expect(await listedChartSummaries(env.DB, [fingerprint, 'bmfp0:unknown'])).toEqual({
      [fingerprint]: { players: 0, plays: 0, clears: 0 },
    });

    await list();
    expect(await listedChartsets(env.DB, [fingerprint, 'bmfp0:other', 7])).toEqual({
      [fingerprint]: { id: '5', title: 'Fixture Work' },
    });
    expect(await listedChartSummaries(env.DB, [fingerprint])).toEqual({
      [fingerprint]: { players: 1, plays: 1, clears: 0 },
    });
    expect(await listedChartSummaries(env.DB, 'not a list')).toEqual({});
  });
});

describe('The chart page and the Registry', () => {
  test('names the Registry tracks that publish the chart, and their name when the plays gave none', async () => {
    const { env, request, fingerprint } = fixture;
    const path = `/charts/${encodeURIComponent(fingerprint)}`;
    expect(await (await request(path)).text()).not.toContain('data-registry');

    env.REGISTRY = registry({
      chartTracks: async (fingerprints) => ({
        [fingerprints[0]!]: [
          {
            trackId: '018bcfe5-6800-7000-8000-000000000020',
            title: 'Registry Track',
            artist: 'Registry Artist',
            publisher: 'Registry Publisher',
            chartTitle: 'Registry Chart',
            chartSubtitle: null,
          },
        ],
      }),
    });
    env.REGISTRY_ORIGIN = 'https://registry.example.test';
    try {
      let html = await (await request(path)).text();
      expect(html).toContain('data-registry');
      expect(html).toContain('href="https://registry.example.test/tracks/018bcfe5-6800-7000-8000-000000000020"');
      expect(html).toContain('Registry Publisher');

      await env.DB.prepare('update chart set title = null, artist = null where chart_fingerprint = ?')
        .bind(fingerprint)
        .run();
      html = await (await request(path)).text();
      expect(html).toContain('<title>Registry Chart');
      expect(html).toContain('Registry Artist');

      // A Registry that fails leaves the page as it is without one.
      env.REGISTRY = registry({ chartTracks: () => Promise.reject(new Error('down')) });
      const response = await request(path);
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain('data-registry');
    } finally {
      delete env.REGISTRY;
      delete env.REGISTRY_ORIGIN;
    }
  });
});
