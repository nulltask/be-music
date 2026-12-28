import { describe, expect, it } from 'vite-plus/test';
import { REQUIRED_CAPABILITIES } from './manifest-schema.ts';
import { resolveProfileFiles, selectManifestProfile } from './profile-resolve.ts';
import { CHART_ID, sampleManifest } from './test-fixture.ts';

const ALL = new Set<string>(REQUIRED_CAPABILITIES);
const MANIFEST_URL = 'https://registry.be-music.app/v0/releases/r/manifest.json';

describe('selectManifestProfile', () => {
  it('prefers an optimized profile', () => {
    expect(selectManifestProfile(sampleManifest(), ALL)).toEqual({
      profile: sampleManifest().profiles[1],
      unsupported: [],
    });
  });

  it('falls back to the original profile and says why the optimized one is unsupported', () => {
    const selection = selectManifestProfile(sampleManifest(), new Set(['bms']));
    expect(selection.profile?.id).toBe('native-original');
    expect(selection.unsupported).toEqual([{ profileId: 'native-web', missingCapabilities: ['audio-opus'] }]);
  });

  it('takes the first optimized profile it supports, in the manifest’s order', () => {
    const manifest = sampleManifest();
    const [original, web] = manifest.profiles;
    const lossless = { ...web!, id: 'native-web-lossless', requiredCapabilities: [] };
    manifest.profiles = [web!, lossless, original!];
    expect(selectManifestProfile(manifest, ALL).profile?.id).toBe('native-web');
    const withoutOpus = selectManifestProfile(manifest, new Set(['bms']));
    expect(withoutOpus.profile?.id).toBe('native-web-lossless');
    expect(withoutOpus.unsupported).toEqual([{ profileId: 'native-web', missingCapabilities: ['audio-opus'] }]);
  });

  it('checks only the selected chart when the profile declares its delivery capabilities', () => {
    const manifest = sampleManifest();
    const other = { ...manifest.charts[0]!, chartId: manifest.releaseId, requiredCapabilities: ['bms', 'dp'] };
    manifest.charts.push(other);
    for (const profile of manifest.profiles) profile.chartIds.push(other.chartId);
    manifest.profiles[1]!.chartCapabilities = { [CHART_ID]: [], [other.chartId]: ['audio-opus'] };
    expect(selectManifestProfile(manifest, new Set(['bms']), CHART_ID).profile?.id).toBe('native-web');
    expect(selectManifestProfile(manifest, new Set(['bms']), other.chartId).profile).toBeUndefined();
  });

  it('counts the capabilities the charts require', () => {
    const manifest = sampleManifest();
    manifest.charts[0]!.requiredCapabilities.push('random');
    const selection = selectManifestProfile(manifest, new Set(['bms', 'audio-opus']));
    expect(selection.profile).toBeUndefined();
    expect(selection.unsupported).toEqual([
      { profileId: 'native-original', missingCapabilities: ['random'] },
      { profileId: 'native-web', missingCapabilities: ['random'] },
    ]);
  });
});

describe('resolveProfileFiles', () => {
  it('resolves blobs and charts against the manifest URL', () => {
    const manifest = sampleManifest();
    expect(resolveProfileFiles(manifest, manifest.profiles[0]!, MANIFEST_URL)).toEqual([
      {
        path: 'example/7key.bms',
        role: 'chart',
        url: 'https://registry.be-music.app/v0/releases/r/files/example-7key.bms',
        sha256: 'a'.repeat(64),
        size: 2048,
        mediaType: 'text/plain',
        md5: 'c'.repeat(32),
      },
      {
        path: 'example/kick.wav',
        role: 'asset',
        url: 'https://registry.be-music.app/v0/releases/r/files/kick.wav',
        sha256: 'b'.repeat(64),
        size: 4096,
        mediaType: 'audio/wav',
      },
    ]);
  });

  it('resolves a bundle slice to its bundle and range', () => {
    const manifest = sampleManifest();
    expect(resolveProfileFiles(manifest, manifest.profiles[1]!, MANIFEST_URL)[1]).toEqual({
      path: 'example/kick.wav',
      role: 'asset',
      url: 'https://registry.be-music.app/v0/releases/r/b/1',
      sha256: 'f'.repeat(64),
      size: 1000,
      mediaType: 'audio/ogg',
      range: { offset: 0, length: 1000 },
    });
  });

  it('returns only the selected chart and its mapped assets', () => {
    const manifest = sampleManifest();
    manifest.charts[0]!.assetRefs = [];
    expect(
      resolveProfileFiles(manifest, manifest.profiles[0]!, MANIFEST_URL, [CHART_ID]).map(({ role }) => role),
    ).toEqual(['chart']);
    expect(resolveProfileFiles(manifest, manifest.profiles[0]!, MANIFEST_URL, [])).toEqual([]);
  });

  it('throws on references a validated manifest never has', () => {
    const manifest = sampleManifest();
    delete manifest.sourceFiles[0]!.url;
    expect(() => resolveProfileFiles(manifest, manifest.profiles[0]!, MANIFEST_URL)).toThrow(CHART_ID);
    const unbundled = sampleManifest();
    unbundled.profiles[1]!.bundles = [];
    expect(() => resolveProfileFiles(unbundled, unbundled.profiles[1]!, MANIFEST_URL)).toThrow('unknown bundle');
  });
});
