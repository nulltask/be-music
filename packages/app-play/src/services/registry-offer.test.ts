import type { CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test, vi } from 'vite-plus/test';
import { newestEntries, readRegistryOffer, starterCatalogURLs } from './registry-offer.ts';

const origin = 'https://registry.example';
const entry: CatalogEntry = {
  releaseId: '018bcfe5-6800-7000-8000-000000000001',
  distributionId: '018bcfe5-6800-7000-8000-000000000002',
  trackId: '018bcfe5-6800-7000-8000-000000000003',
  publisher: { id: '018bcfe5-6800-7000-8000-000000000004', name: 'Artist', kind: 'artist' },
  title: 'One',
  artist: 'Artist',
  manifestURL: '/v0/releases/018bcfe5-6800-7000-8000-000000000001/manifest',
  manifestDigest: 'a'.repeat(64),
};
const packageId = '018bcfe5-6800-7000-8000-000000000010';
const catalog = {
  schemaVersion: '0.0.0',
  issuer: origin,
  target: { type: 'package', id: packageId, name: 'Starter' },
  revision: 1,
  updatedAt: '2026-12-01T00:00:00.000Z',
  entries: [{ ...entry, position: 0 }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('starterCatalogURLs', () => {
  test('lists the Packages’ catalog URLs, resolved against the page', () => {
    expect(
      starterCatalogURLs(
        { packages: [{ catalogURL: `/v0/catalogs/package/${packageId}` }, { catalogURL: 3 }] },
        `${origin}/v0/discover/starter`,
      ),
    ).toEqual([`${origin}/v0/catalogs/package/${packageId}`]);
    expect(() => starterCatalogURLs({}, origin)).toThrow('not a list');
  });
});

describe('newestEntries', () => {
  test('validates the entries and resolves their URLs', () => {
    const [offered] = newestEntries({ issuer: origin, entries: [entry] }, `${origin}/v0/discover/new`);
    expect(offered).toEqual({ issuer: origin, entry: { ...entry, manifestURL: `${origin}${entry.manifestURL}` } });
    expect(() => newestEntries({ issuer: origin, entries: [{ title: 'x' }] }, origin)).toThrow('invalid');
    expect(() => newestEntries({ entries: [] }, origin)).toThrow('issuer');
  });
});

describe('readRegistryOffer', () => {
  test('reads the starter Packages’ catalogs and the newest releases', async () => {
    const doFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${origin}/v0/discover/starter`)
        return json({
          packages: [{ id: packageId, name: 'Starter', catalogURL: `/v0/catalogs/package/${packageId}` }],
        });
      if (url === `${origin}/v0/catalogs/package/${packageId}`) return json(catalog);
      if (url === `${origin}/v0/discover/new?limit=50`) return json({ issuer: origin, entries: [], nextCursor: null });
      return json({}, 404);
    });
    const offer = await readRegistryOffer(origin, { fetch: doFetch as typeof fetch, warn: vi.fn() });
    expect(offer.starter.map(({ issuer, entry: { releaseId } }) => [issuer, releaseId])).toEqual([
      [origin, entry.releaseId],
    ]);
    expect(offer.newest).toEqual([]);
    expect(doFetch).toHaveBeenCalledWith(`${origin}/v0/discover/starter`, { credentials: 'omit' });
  });

  test('leaves a part it cannot read empty and says so', async () => {
    const warn = vi.fn();
    const doFetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/new') ? json({ issuer: origin, entries: [entry] }) : json({}, 503),
    );
    const offer = await readRegistryOffer(origin, { fetch: doFetch as typeof fetch, warn });
    expect(offer.starter).toEqual([]);
    expect(offer.newest).toHaveLength(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Registry offer: the starter set could not be read',
      expect.any(Error),
    );
  });

  test('stops when the read is cut short', async () => {
    const controller = new AbortController();
    controller.abort();
    const doFetch = vi.fn(async () => {
      throw new DOMException('aborted', 'AbortError');
    });
    await expect(
      readRegistryOffer(origin, { fetch: doFetch as typeof fetch, signal: controller.signal, warn: vi.fn() }),
    ).rejects.toThrow();
  });
});
