import { describe, expect, it } from 'vite-plus/test';
import { computeManifestDigest } from './canonical-json.ts';
import type { RegistryIssue } from './issues.ts';
import type { BMSReleaseManifestV0 } from './manifest-schema.ts';
import { parseBMSReleaseManifest, validateBMSReleaseManifest } from './manifest-validate.ts';
import { CHART_ID, sampleManifest } from './test-fixture.ts';

function issuesOf(manifest: unknown): RegistryIssue[] {
  return validateBMSReleaseManifest(manifest).issues;
}

function codesOf(manifest: unknown): string[] {
  return issuesOf(manifest).map((found) => `${found.code} ${found.path}`);
}

function edit(change: (manifest: BMSReleaseManifestV0) => void): BMSReleaseManifestV0 {
  const manifest = sampleManifest();
  change(manifest);
  return manifest;
}

describe('validateBMSReleaseManifest', () => {
  it('accepts the sample manifest without issues', () => {
    const result = validateBMSReleaseManifest(sampleManifest());
    expect(result).toEqual({ ok: true, manifest: sampleManifest(), issues: [] });
  });

  it('ignores unknown fields of a later 0.x and leaves them out of the output', () => {
    const value = { ...sampleManifest(), schemaVersion: '0.4.0', futureField: { x: 1 } };
    const result = validateBMSReleaseManifest(value);
    expect(result.ok).toBe(true);
    expect(result.ok && 'futureField' in result.manifest).toBe(false);
  });

  it('accepts the KaleidBeat chart formats', () => {
    for (const format of ['mbm', 'bmc', 'bmd'] as const) {
      expect(issuesOf(edit((m) => (m.charts[0]!.format = format)))).toEqual([]);
    }
  });

  it('refuses another major version before reading the rest', () => {
    expect(validateBMSReleaseManifest({ schemaVersion: '2.0.0' })).toEqual({
      ok: false,
      issues: [expect.objectContaining({ code: 'UNSUPPORTED_MANIFEST_VERSION', path: '/schemaVersion' })],
    });
  });

  it('reports schema violations with JSON Pointers', () => {
    const manifest = edit((m) => {
      m.charts[0]!.md5 = 'NOT-MD5';
      m.sourceFiles[1]!.size = -1;
      m.charts[0]!.bpm = { initial: 0, min: 150, max: 150 };
      m.issuer = 'https://registry.be-music.app/path';
    });
    expect(codesOf(manifest)).toEqual(
      expect.arrayContaining([
        'SCHEMA_VIOLATION /charts/0/md5',
        'SCHEMA_VIOLATION /sourceFiles/1/size',
        'SCHEMA_VIOLATION /charts/0/bpm/initial',
        'SCHEMA_VIOLATION /issuer',
      ]),
    );
  });

  it('refuses disallowed URLs and non-UTC dates', () => {
    const manifest = edit((m) => {
      m.sourceFiles[0]!.url = 'javascript:alert(1)';
      m.publishedAt = '2026-12-07T09:00:00+09:00';
    });
    expect(codesOf(manifest)).toEqual(['SCHEMA_VIOLATION /publishedAt', 'SCHEMA_VIOLATION /sourceFiles/0/url']);
  });

  it('refuses an asset mapping with both a blob and a bundle slice', () => {
    const manifest = edit((m) => {
      const original = m.profiles[0]!.assets[0]!;
      const slice = m.profiles[1]!.assets[0]!;
      m.profiles[0]!.assets[0] = { ...original, ...slice } as never;
    });
    expect(validateBMSReleaseManifest(manifest).ok).toBe(false);
  });

  it('checks source paths, duplicates and collisions', () => {
    const manifest = edit((m) => {
      const kick = m.sourceFiles[1]!;
      m.sourceFiles.push({ ...kick, path: 'example/KICK.wav' }, { ...kick }, { ...kick, path: '../escape.wav' });
    });
    expect(codesOf(manifest)).toEqual([
      'PATH_COLLISION /sourceFiles/2/path',
      'DUPLICATE_ID /sourceFiles/3/path',
      'INVALID_PATH /sourceFiles/4/path',
    ]);
  });

  it('checks a chart against its source file', () => {
    const manifest = edit((m) => {
      m.sourceFiles[0] = { ...m.sourceFiles[0]!, role: 'other', sha256: '0'.repeat(64) };
      delete m.sourceFiles[0].url;
    });
    expect(issuesOf(manifest)).toEqual([
      expect.objectContaining({ code: 'INVALID_CHART_SOURCE', chartId: CHART_ID }),
      expect.objectContaining({ code: 'INVALID_CHART_SOURCE', chartId: CHART_ID }),
      expect.objectContaining({ code: 'HASH_MISMATCH', path: '/charts/0/sha256', chartId: CHART_ID }),
    ]);
  });

  it('checks ids and references across charts and profiles', () => {
    const manifest = edit((m) => {
      m.charts.push({ ...m.charts[0]! });
      m.profiles.push({ ...m.profiles[1]! });
      m.profiles[0]!.chartIds.push('018bcfe5-6800-7000-8000-0000000000ff');
      m.profiles[0]!.assets[0]!.sourcePath = 'example/missing.wav';
    });
    expect(codesOf(manifest)).toEqual([
      'DUPLICATE_ID /charts/1/chartId',
      'UNKNOWN_REFERENCE /profiles/0/assets/0/sourcePath',
      // The kick is no longer mapped, so the chart's asset does not resolve in that profile.
      'UNRESOLVED_ASSET /profiles/0/chartIds/0',
      'UNKNOWN_REFERENCE /profiles/0/chartIds/1',
      'DUPLICATE_ID /profiles/2/id',
    ]);
  });

  it('warns when a profile does not map an asset a chart needs', () => {
    const manifest = edit((m) => {
      m.charts[0]!.assetRefs.push('example/bga.mp4');
    });
    const result = validateBMSReleaseManifest(manifest);
    expect(result.ok).toBe(true);
    expect(result.issues.map((found) => `${found.severity} ${found.code}`)).toEqual([
      'warning UNRESOLVED_ASSET',
      'warning UNRESOLVED_ASSET',
    ]);
  });

  it('checks bundle slices', () => {
    const manifest = edit((m) => {
      const asset = m.profiles[1]!.assets[0]!;
      if (asset.bundleSlice !== undefined) {
        asset.bundleSlice.offset = 1;
      }
    });
    expect(codesOf(manifest)).toEqual(['BUNDLE_SLICE_OUT_OF_RANGE /profiles/1/assets/0/bundleSlice']);
    const unknown = edit((m) => {
      m.profiles[1]!.bundles = [];
    });
    expect(codesOf(unknown)).toEqual(['UNKNOWN_REFERENCE /profiles/1/assets/0/bundleSlice/bundleId']);
  });

  it('keeps charts that did not resolve completely out of profiles', () => {
    const manifest = edit((m) => {
      m.charts[0]!.resolutionComplete = false;
    });
    expect(codesOf(manifest)).toEqual([
      'INCOMPLETE_CHART_IN_PROFILE /profiles/0/chartIds/0',
      'INCOMPLETE_CHART_IN_PROFILE /profiles/1/chartIds/0',
    ]);
  });

  it('refuses unknown required capabilities', () => {
    const manifest = edit((m) => {
      m.charts[0]!.requiredCapabilities.push('holography');
      m.profiles[1]!.requiredCapabilities.push('audio-mp3');
    });
    expect(codesOf(manifest)).toEqual([
      'UNKNOWN_CAPABILITY /charts/0/requiredCapabilities/1',
      'UNKNOWN_CAPABILITY /profiles/1/requiredCapabilities/2',
    ]);
  });

  it('follows the rights', () => {
    const manifest = edit((m) => {
      m.rights.originalDownload = false;
      m.distributions = {
        originalArchive: { sha256: '1'.repeat(64), size: 1, mediaType: 'application/zip', url: 'original.zip' },
        compactArchive: { sha256: '2'.repeat(64), size: 1, mediaType: 'application/zip', url: 'compact.zip' },
        bemuse: {
          manifestURL: 'bemuse/bemuse-song.json',
          chartIds: [CHART_ID, '018bcfe5-6800-7000-8000-0000000000ff'],
        },
      };
    });
    expect(codesOf(manifest)).toEqual([
      'RIGHTS_VIOLATION /profiles/0/kind',
      'RIGHTS_VIOLATION /distributions/originalArchive',
      'RIGHTS_VIOLATION /distributions/compactArchive',
      'RIGHTS_VIOLATION /distributions/bemuse',
      'UNKNOWN_REFERENCE /distributions/bemuse/chartIds/1',
    ]);
  });

  it('offers a compact archive only where the originals may be downloaded and derivatives made', () => {
    const compactArchive = { sha256: '2'.repeat(64), size: 1, mediaType: 'application/zip', url: 'compact.zip' };
    const allowed = edit((m) => {
      m.rights.originalDownload = true;
      m.rights.derivatives = true;
      m.distributions = { compactArchive };
    });
    expect(codesOf(allowed)).toEqual([]);
    const noDerivatives = edit((m) => {
      m.rights.originalDownload = true;
      m.rights.derivatives = false;
      m.distributions = { compactArchive };
    });
    expect(codesOf(noDerivatives)).toEqual(['RIGHTS_VIOLATION /distributions/compactArchive']);
  });

  it('checks presentation references', () => {
    const manifest = edit((m) => {
      m.presentation = {
        readmePath: 'example/readme.txt',
        loudness: {
          integratedLufs: -9.5,
          truePeakDbtp: -0.3,
          algorithm: 'bs1770-js-v0',
          referenceChartId: '018bcfe5-6800-7000-8000-0000000000ff',
        },
      };
    });
    expect(codesOf(manifest)).toEqual([
      'UNKNOWN_REFERENCE /presentation/readmePath',
      'UNKNOWN_REFERENCE /presentation/loudness/referenceChartId',
    ]);
  });
});

describe('parseBMSReleaseManifest', () => {
  const text = JSON.stringify(sampleManifest(), null, 2);

  it('validates text and bytes and returns the JCS digest', () => {
    const fromText = parseBMSReleaseManifest(text);
    const fromBytes = parseBMSReleaseManifest(new TextEncoder().encode(text));
    expect(fromText).toEqual(fromBytes);
    expect(fromText.ok && fromText.manifestDigest).toBe(computeManifestDigest(sampleManifest()));
  });

  it('digests unknown fields too', () => {
    const withExtra = parseBMSReleaseManifest(JSON.stringify({ ...sampleManifest(), futureField: 1 }));
    const plain = parseBMSReleaseManifest(text);
    expect(withExtra.ok && plain.ok && withExtra.manifestDigest !== plain.manifestDigest).toBe(true);
  });

  it('refuses duplicate keys, broken UTF-8, a BOM and oversized documents', () => {
    expect(parseBMSReleaseManifest('{"schemaVersion":"0.0.0","schemaVersion":"0.0.0"}')).toEqual({
      ok: false,
      issues: [expect.objectContaining({ code: 'DUPLICATE_KEY' })],
    });
    expect(parseBMSReleaseManifest(Uint8Array.of(0x7b, 0xff, 0x7d)).issues[0]?.code).toBe('INVALID_JSON');
    expect(parseBMSReleaseManifest(`﻿${text}`).issues[0]?.code).toBe('INVALID_JSON');
    expect(parseBMSReleaseManifest(text, { maxBytes: 100 }).issues[0]?.code).toBe('DOCUMENT_TOO_LARGE');
    expect(parseBMSReleaseManifest(new TextEncoder().encode(text), { maxBytes: 100 }).issues[0]?.code).toBe(
      'DOCUMENT_TOO_LARGE',
    );
  });

  it('counts the size limit in UTF-8 bytes', () => {
    // 40 three-byte characters: 40 UTF-16 code units, 122 bytes with the quotes.
    const wide = JSON.stringify('音'.repeat(40));
    expect(parseBMSReleaseManifest(wide, { maxBytes: 121 }).issues[0]?.code).toBe('DOCUMENT_TOO_LARGE');
    expect(parseBMSReleaseManifest(wide, { maxBytes: 122 }).issues[0]?.code).toBe('SCHEMA_VIOLATION');
  });
});
