import { describe, expect, it } from 'vite-plus/test';
import { type BMSLibraryCatalogV1, parseBMSLibraryCatalog, validateBMSLibraryCatalog } from './catalog.ts';

function sampleCatalog(): BMSLibraryCatalogV1 {
  return {
    schemaVersion: '1.0.0',
    issuer: 'https://registry.be-music.app',
    target: { type: 'compilation', id: '018bcfe5-6800-7000-8000-000000000010', name: 'Example Compilation' },
    revision: 3,
    editionId: '018bcfe5-6800-7000-8000-000000000011',
    updatedAt: '2026-12-07T00:00:00.000Z',
    entries: [
      {
        trackId: '018bcfe5-6800-7000-8000-000000000003',
        distributionId: '018bcfe5-6800-7000-8000-000000000002',
        releaseId: '018bcfe5-6800-7000-8000-000000000004',
        manifestURL: 'https://registry.be-music.app/v1/releases/018bcfe5-6800-7000-8000-000000000004/manifest',
        manifestDigest: 'a'.repeat(64),
        title: 'Example',
        artist: 'Example Artist',
        publisher: { id: '018bcfe5-6800-7000-8000-000000000005', kind: 'artist', name: 'Example Artist' },
        position: 0,
      },
    ],
  };
}

describe('validateBMSLibraryCatalog', () => {
  it('accepts a compilation page', () => {
    expect(validateBMSLibraryCatalog(sampleCatalog())).toEqual({ ok: true, catalog: sampleCatalog() });
    expect(parseBMSLibraryCatalog(JSON.stringify(sampleCatalog())).ok).toBe(true);
  });

  it('refuses another major version', () => {
    expect(validateBMSLibraryCatalog({ schemaVersion: '2.0.0' }).ok).toBe(false);
    expect(validateBMSLibraryCatalog({ schemaVersion: '2.0.0' })).toMatchObject({
      issues: [{ code: 'UNSUPPORTED_CATALOG_VERSION' }],
    });
  });

  it('keeps editions and positions to compilations', () => {
    const catalog = { ...sampleCatalog(), target: { ...sampleCatalog().target, type: 'artist' as const } };
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({
      ok: false,
      issues: [{ path: '/editionId' }, { path: '/entries/0/position' }],
    });
  });

  it('refuses a release twice on a page', () => {
    const catalog = sampleCatalog();
    catalog.entries.push({ ...catalog.entries[0]!, position: 1 });
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({
      ok: false,
      issues: [{ code: 'DUPLICATE_ID', path: '/entries/1/releaseId' }],
    });
  });

  it('refuses a manifest URL on another scheme', () => {
    const catalog = sampleCatalog();
    catalog.entries[0]!.manifestURL = 'http://example.com/manifest.json';
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({
      ok: false,
      issues: [{ code: 'SCHEMA_VIOLATION', path: '/entries/0/manifestURL' }],
    });
  });
});
