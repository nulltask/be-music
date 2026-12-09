/** A small, valid manifest for tests: one chart, its audio, an original and an optimized profile. */
import type { BMSPackageManifestV0 } from './manifest-schema.ts';

export const CHART_ID = '018bcfe5-6800-7000-8000-000000000001';
const CHART_SHA256 = 'a'.repeat(64);

export function sampleManifest(): BMSPackageManifestV0 {
  return {
    schemaVersion: '0.0.0',
    issuer: 'https://registry.be-music.app',
    distributionId: '018bcfe5-6800-7000-8000-000000000002',
    trackId: '018bcfe5-6800-7000-8000-000000000003',
    releaseId: '018bcfe5-6800-7000-8000-000000000004',
    revision: 1,
    publishedAt: '2026-12-07T00:00:00Z',
    publisher: { id: '018bcfe5-6800-7000-8000-000000000005', kind: 'artist', name: 'Example Artist' },
    track: { title: 'Example', artist: 'Example Artist', credits: [{ name: 'Example Artist', role: 'music' }] },
    rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
    sourceFiles: [
      {
        path: 'example/7key.bms',
        role: 'chart',
        sha256: CHART_SHA256,
        size: 2048,
        mediaType: 'text/plain',
        url: 'files/example-7key.bms',
      },
      { path: 'example/kick.wav', role: 'audio', sha256: 'b'.repeat(64), size: 4096, mediaType: 'audio/wav' },
    ],
    charts: [
      {
        chartId: CHART_ID,
        format: 'bms',
        sourcePath: 'example/7key.bms',
        sha256: CHART_SHA256,
        md5: 'c'.repeat(32),
        chartFingerprint: `bmfp0:${'d'.repeat(64)}`,
        encoding: 'shift_jis',
        mode: '7',
        title: 'Example [7KEY]',
        bpm: { initial: 150, min: 150, max: 150 },
        features: [],
        requiredCapabilities: ['bms'],
        assetRefs: ['example/kick.wav'],
        resolutionComplete: true,
      },
    ],
    profiles: [
      {
        id: 'native-original',
        kind: 'original',
        chartIds: [CHART_ID],
        requiredCapabilities: ['bms'],
        assets: [
          {
            sourcePath: 'example/kick.wav',
            blob: { sha256: 'b'.repeat(64), size: 4096, mediaType: 'audio/wav', url: 'files/kick.wav' },
          },
        ],
      },
      {
        id: 'native-web',
        kind: 'optimized',
        chartIds: [CHART_ID],
        requiredCapabilities: ['bms', 'audio-opus'],
        bundles: [
          {
            id: 'audio-1',
            blob: { sha256: 'e'.repeat(64), size: 1000, mediaType: 'application/octet-stream', url: 'b/1' },
          },
        ],
        assets: [
          {
            sourcePath: 'example/kick.wav',
            bundleSlice: {
              bundleId: 'audio-1',
              offset: 0,
              length: 1000,
              sha256: 'f'.repeat(64),
              mediaType: 'audio/ogg',
            },
          },
        ],
      },
    ],
  };
}
