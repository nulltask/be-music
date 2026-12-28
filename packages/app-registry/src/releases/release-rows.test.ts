import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import { releaseBlobRows, releaseChartRows } from './release-rows.ts';

const CHART = 'a'.repeat(64);
const SOUND = 'b'.repeat(64);
const ZIP = 'c'.repeat(64);

describe('releaseChartRows', () => {
  test('gives each chart a revision ID of its own, in the order of the manifest', () => {
    const chart = (chartId: string, sourcePath: string) => ({
      chartId,
      sourcePath,
      sha256: CHART,
      md5: 'd'.repeat(32),
      chartFingerprint: `f-${chartId}`,
      format: 'bms',
      title: 'Song',
      artist: 'Artist',
      mode: '7K',
      requiredCapabilities: ['ignored'],
    });
    const charts = [chart('c1', 'a.bms'), chart('c2', 'b.bms')] as unknown as BMSReleaseManifestV0['charts'];
    let next = 0;
    const rows = releaseChartRows(charts, () => `revision-${++next}`);
    expect(rows).toEqual([
      expect.objectContaining({ chartId: 'c1', revisionId: 'revision-1', path: 'a.bms', fingerprint: 'f-c1' }),
      expect.objectContaining({ chartId: 'c2', revisionId: 'revision-2', path: 'b.bms', fingerprint: 'f-c2' }),
    ]);
    expect(rows[0]).toMatchObject({ sha256: CHART, md5: 'd'.repeat(32), format: 'bms' });
    expect(JSON.parse(rows[0]!.metadata)).toEqual({ title: 'Song', artist: 'Artist', mode: '7K' });
  });
});

describe('releaseBlobRows', () => {
  const own = (sha256: string) => `https://files.example/releases/r1/files/${sha256}`;
  const manifest = {
    releaseId: 'r1',
    sourceFiles: [
      { path: 'a.bms', role: 'chart', sha256: CHART, size: 3, mediaType: 'text/plain', url: own(CHART) },
      // Another Release delivers it.
      {
        path: 'k.wav',
        role: 'audio',
        sha256: SOUND,
        size: 4,
        mediaType: 'audio/wav',
        url: `https://files.example/releases/r0/files/${SOUND}`,
      },
    ],
    charts: [],
    profiles: [],
    distributions: {
      originalArchive: { sha256: ZIP, size: 9, mediaType: 'application/zip', url: own(ZIP) },
    },
  } as unknown as BMSReleaseManifestV0;
  const keys = (indexed?: ReadonlySet<string>) =>
    Object.fromEntries(releaseBlobRows(manifest, indexed).map(({ sha256, key }) => [sha256, key]));

  test('keeps a ZIP as its index where there is one, and any other blob under its own key', () => {
    expect(keys(new Set([ZIP]))).toEqual({ [CHART]: `blobs/${CHART}`, [ZIP]: `archives/${ZIP}.json` });
    expect(keys(new Set())).toEqual({ [CHART]: `blobs/${CHART}`, [ZIP]: `blobs/${ZIP}` });
  });

  test('takes every ZIP for indexed when the preparation stored them in the same run', () => {
    expect(keys()[ZIP]).toBe(`archives/${ZIP}.json`);
  });
});
