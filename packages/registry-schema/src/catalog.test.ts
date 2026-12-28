import { describe, expect, it } from 'vite-plus/test';
import {
  type BMSLibraryCatalogV0,
  parseBMSLibraryCatalog,
  validateBMSLibraryCatalog,
  validateCatalogEntries,
} from './catalog.ts';

function sampleCatalog(): BMSLibraryCatalogV0 {
  return {
    schemaVersion: '0.0.0',
    issuer: 'https://registry.be-music.app',
    target: { type: 'package', id: '018bcfe5-6800-7000-8000-000000000010', name: 'Example Package' },
    revision: 3,
    editionId: '018bcfe5-6800-7000-8000-000000000011',
    updatedAt: '2026-12-07T00:00:00.000Z',
    entries: [
      {
        trackId: '018bcfe5-6800-7000-8000-000000000003',
        distributionId: '018bcfe5-6800-7000-8000-000000000002',
        releaseId: '018bcfe5-6800-7000-8000-000000000004',
        manifestURL: 'https://registry.be-music.app/v0/releases/018bcfe5-6800-7000-8000-000000000004/manifest',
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
  it('accepts a package page', () => {
    expect(validateBMSLibraryCatalog(sampleCatalog())).toEqual({ ok: true, catalog: sampleCatalog() });
    expect(parseBMSLibraryCatalog(JSON.stringify(sampleCatalog())).ok).toBe(true);
  });

  it('reads a page published when a Package was a Compilation as a Package page', () => {
    const legacy = { ...sampleCatalog(), target: { ...sampleCatalog().target, type: 'compilation' } };
    expect(validateBMSLibraryCatalog(legacy)).toEqual({ ok: true, catalog: sampleCatalog() });
  });

  it('checks the paths and selection of chart summaries', () => {
    const catalog = sampleCatalog();
    const entry = catalog.entries[0]!;
    entry.chartIds = [entry.releaseId];
    entry.charts = [
      {
        chartId: entry.trackId,
        format: 'bms',
        sourcePath: '../chart.bms',
        sha256: 'b'.repeat(64),
        md5: 'c'.repeat(32),
        chartFingerprint: 'bmfp0:' + 'd'.repeat(64),
        mode: '7',
        title: 'Example',
        requiredCapabilities: ['bms'],
      },
    ];
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({
      ok: false,
      issues: [{ code: 'INVALID_PATH' }, { code: 'UNKNOWN_REFERENCE' }],
    });
  });

  it('refuses another major version', () => {
    expect(validateBMSLibraryCatalog({ schemaVersion: '2.0.0' }).ok).toBe(false);
    expect(validateBMSLibraryCatalog({ schemaVersion: '2.0.0' })).toMatchObject({
      issues: [{ code: 'UNSUPPORTED_CATALOG_VERSION' }],
    });
  });

  it('keeps editions and positions to packages', () => {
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

describe('validateCatalogEntries', () => {
  const entry = () => {
    const { position: _, ...rest } = sampleCatalog().entries[0]!;
    return rest;
  };

  it('accepts entries outside a catalog page', () => {
    expect(validateCatalogEntries([entry()])).toEqual({ ok: true, entries: [entry()] });
    expect(validateCatalogEntries([])).toEqual({ ok: true, entries: [] });
  });

  it('refuses what a page refuses, and a position, which only a Package has', () => {
    expect(validateCatalogEntries({}).ok).toBe(false);
    expect(validateCatalogEntries([entry(), entry()])).toMatchObject({
      ok: false,
      issues: [{ code: 'DUPLICATE_ID', path: '/1/releaseId' }],
    });
    expect(validateCatalogEntries([{ ...entry(), position: 0 }])).toMatchObject({
      ok: false,
      issues: [{ code: 'SCHEMA_VIOLATION', path: '/0/position' }],
    });
  });
});
