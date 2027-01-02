import { describe, expect, test } from 'vite-plus/test';
import type { ScanReport } from '../scan/analyze.ts';
import {
  buildManifest,
  bundleId,
  defaultProfilePlan,
  ManifestProblem,
  mediaTypeOf,
  PASSTHROUGH_RECIPE,
  planBundles,
  planBundlesBeforeReplaced,
  selectionStats,
  type ManifestInput,
} from './manifest.ts';

const sha = (n: number) => n.toString(16).padStart(64, '0');
const id = (n: number) => `0190a000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const report: ScanReport = {
  version: 0,
  generation: 1,
  files: [
    { path: 'song/a.bms', size: 10, sha256: sha(1), role: 'chart' },
    { path: 'song/b.bms', size: 10, sha256: sha(2), role: 'chart' },
    { path: 'song/kick.wav', size: 4, sha256: sha(3), role: 'audio' },
    { path: 'song/readme.txt', size: 4, sha256: sha(4), role: 'other' },
  ],
  charts: [
    {
      path: 'song/a.bms',
      format: 'bms',
      sha256: sha(1),
      md5: '0'.repeat(32),
      chartFingerprint: `bmfp0:${sha(9)}`,
      encoding: 'shift_jis',
      mode: '7',
      title: 'Song',
      artist: 'Ann',
      bpm: 150,
      features: [],
      requiredCapabilities: ['bms'],
      assetRefs: ['song/kick.wav'],
      missingAudio: [],
      missingImages: [],
      resolutionComplete: true,
    },
    {
      path: 'song/b.bms',
      format: 'bms',
      sha256: sha(2),
      md5: '1'.repeat(32),
      chartFingerprint: `bmfp0:${sha(8)}`,
      encoding: 'shift_jis',
      mode: '7',
      title: 'Song',
      bpm: 150,
      features: [],
      requiredCapabilities: ['bms'],
      assetRefs: [],
      missingAudio: ['gone.wav'],
      missingImages: [],
      resolutionComplete: false,
    },
  ],
  issues: [],
  summary: { files: 4, bytes: 28, charts: 2, errors: 0, warnings: 0 },
};

const input = (rights: Partial<ManifestInput['rights']>): ManifestInput => ({
  issuer: 'https://registry.be-music.app',
  distributionId: id(1),
  trackId: id(2),
  releaseId: id(3),
  revision: 1,
  publishedAt: '2026-12-07T00:00:00.000Z',
  publisher: { id: id(4), kind: 'artist', name: 'Ann' },
  track: { title: 'Song', artist: 'Ann' },
  rights: { webPlayback: true, originalDownload: false, derivatives: false, bemuseDistribution: false, ...rights },
  report,
  chartIds: new Map([
    ['song/a.bms', id(5)],
    ['song/b.bms', id(6)],
  ]),
});

describe('selectionStats', () => {
  const stats = { bpmMin: 150, bpmMax: 150, notes: 4, durationSeconds: 2.4 };

  test('names the algorithm the scan counted the notes with', () => {
    const counted = { ...stats, noteCountAlgorithm: 'be-music-unconditional-v0' };
    expect(selectionStats({ bpm: 150, stats: counted }).noteCount).toEqual({
      value: 4,
      algorithm: 'be-music-unconditional-v0',
    });
  });
});

describe('buildManifest', () => {
  test('delivers the originals when they may be downloaded, and leaves out charts missing sounds', () => {
    const { manifest, excludedCharts } = buildManifest(input({ originalDownload: true }));
    expect(manifest.profiles).toEqual([
      {
        id: 'native-original',
        kind: 'original',
        chartIds: [id(5)],
        chartCapabilities: { [id(5)]: [] },
        requiredCapabilities: ['bms'],
        assets: [
          {
            sourcePath: 'song/kick.wav',
            blob: { sha256: sha(3), size: 4, mediaType: 'audio/wav', url: `files/${sha(3)}` },
          },
        ],
      },
    ]);
    expect(manifest.sourceFiles.every((file) => file.url !== undefined)).toBe(true);
    expect(manifest.sourceFiles.find((file) => file.path === 'song/readme.txt')?.role).toBe('readme');
    expect(manifest.presentation).toEqual({ readmePath: 'song/readme.txt' });
    expect(excludedCharts).toEqual([{ path: 'song/b.bms', reason: 'unresolved-assets' }]);
  });

  test('passes the assets through when only browser play is allowed, and links only the charts', () => {
    const { manifest } = buildManifest(input({}));
    expect(manifest.profiles[0]).toMatchObject({ id: 'native-web', kind: 'optimized', conversion: PASSTHROUGH_RECIPE });
    const linked = manifest.sourceFiles.filter((file) => file.url !== undefined).map((file) => file.path);
    expect(linked).toEqual(['song/a.bms', 'song/b.bms']);
  });

  test('maps an asset held by a bundle to its slice, and lists the bundle', () => {
    const bundles = [{ id: bundleId(0), sha256: sha(7), size: 9, offsets: new Map([[sha(3), 5]]) }];
    const { manifest } = buildManifest({
      ...input({}),
      profiles: [{ ...defaultProfilePlan(input({}).rights), bundles }],
    });
    expect(manifest.profiles[0]).toMatchObject({
      assets: [
        {
          sourcePath: 'song/kick.wav',
          bundleSlice: { bundleId: 'bundle-0001', offset: 5, length: 4, sha256: sha(3), mediaType: 'audio/wav' },
        },
      ],
      bundles: [
        {
          id: 'bundle-0001',
          blob: { sha256: sha(7), size: 9, mediaType: 'application/octet-stream', url: `files/${sha(7)}` },
        },
      ],
    });
  });

  test('writes each planned profile in order, mapping a converted source to its file', () => {
    const converted = new Map([[sha(3), { sha256: sha(5), size: 2, mediaType: 'audio/ogg' }]]);
    const bundles = [{ id: bundleId(0), sha256: sha(7), size: 9, offsets: new Map([[sha(5), 3]]) }];
    const conversion = {
      recipeId: 'web-opus-0',
      toolchain: 'ffmpeg',
      parameters: { bitrate: 96000, monoBitrate: 48000 },
    };
    const { manifest } = buildManifest({
      ...input({ derivatives: true }),
      profiles: [
        { id: 'native-web-opus', kind: 'optimized', capabilities: ['audio-opus'], conversion, converted },
        { id: 'native-web-opus-bundled', kind: 'optimized', capabilities: ['audio-opus'], converted, bundles },
        defaultProfilePlan({ originalDownload: false }),
      ],
    });
    expect(manifest.profiles.map((profile) => profile.id)).toEqual([
      'native-web-opus',
      'native-web-opus-bundled',
      'native-web',
    ]);
    const [opus, bundled, fallback] = manifest.profiles;
    expect(opus).toMatchObject({ requiredCapabilities: ['audio-opus', 'bms'], conversion });
    // The logical path stays the chart's; the blob is the converted file.
    expect(opus!.assets).toEqual([
      {
        sourcePath: 'song/kick.wav',
        blob: { sha256: sha(5), size: 2, mediaType: 'audio/ogg', url: `files/${sha(5)}` },
      },
    ]);
    expect(bundled!.assets).toEqual([
      {
        sourcePath: 'song/kick.wav',
        bundleSlice: { bundleId: 'bundle-0001', offset: 3, length: 2, sha256: sha(5), mediaType: 'audio/ogg' },
      },
    ]);
    expect(fallback).toMatchObject({ requiredCapabilities: ['bms'], conversion: PASSTHROUGH_RECIPE });
    expect(fallback!.assets[0]).toMatchObject({ blob: { sha256: sha(3), mediaType: 'audio/wav' } });
    // The source file stays the original either way.
    expect(manifest.sourceFiles.find((file) => file.path === 'song/kick.wav')).toMatchObject({ sha256: sha(3) });
  });

  describe('the preview of the release', () => {
    const made = { sha256: sha(20), size: 480_000, mediaType: 'audio/ogg' };
    const demo = { path: 'song/demo.wav', size: 5, sha256: sha(21), role: 'audio' as const };
    /** The report with both charts delivered, `named` of which name a preview. */
    const reportWith = (named: readonly string[]): ScanReport => ({
      ...report,
      files: [...report.files, demo],
      charts: report.charts.map((chart) => ({
        ...chart,
        missingAudio: [],
        resolutionComplete: true,
        ...(named.includes(chart.path) ? { previewPath: demo.path } : {}),
      })),
    });
    const presentationOf = (named: readonly string[], preview?: typeof made) => {
      const { manifest } = buildManifest({
        ...input({ derivatives: true }),
        report: reportWith(named),
        ...(preview === undefined ? {} : { preview }),
      });
      return manifest.presentation;
    };

    test('is the one made for charts that name none', () => {
      expect(presentationOf([], made)).toEqual({
        preview: { ...made, url: `files/${made.sha256}` },
        readmePath: 'song/readme.txt',
      });
      expect(presentationOf([])).toEqual({ readmePath: 'song/readme.txt' });
    });

    test('is the one another chart names, before the one made', () => {
      const named = { sha256: demo.sha256, size: 5, mediaType: 'audio/wav', url: `files/${demo.sha256}` };
      expect(presentationOf(['song/b.bms'])?.preview).toEqual(named);
      expect(presentationOf(['song/b.bms'], made)?.preview).toEqual(named);
    });

    test('is left out when every chart names its own', () => {
      expect(presentationOf(['song/a.bms', 'song/b.bms'], made)?.preview).toBeUndefined();
    });
  });

  test('refuses a release that cannot be played', () => {
    expect(() => buildManifest(input({ webPlayback: false }))).toThrow(ManifestProblem);
    const unresolved = { ...report, charts: [report.charts[1]!] };
    expect(() => buildManifest({ ...input({}), report: unresolved })).toThrow(/No chart has all of its sounds/);
  });
});

describe('planBundles', () => {
  const limits = { fileMaxBytes: 10, bundleMaxBytes: 16 };
  const file = (n: number, size: number) => ({ sha256: sha(n), size });

  test('fills bundles in order, holding a repeated file once', () => {
    const groups = planBundles([file(1, 8), file(2, 8), file(1, 8), file(3, 6), file(4, 4)], limits);
    expect(groups).toEqual([
      [file(1, 8), file(2, 8)],
      [file(3, 6), file(4, 4)],
    ]);
  });

  test('leaves out large and empty files, and a group of one', () => {
    expect(planBundles([file(1, 11), file(2, 0), file(3, 5)], limits)).toEqual([]);
    expect(planBundles([file(1, 10), file(2, 10), file(3, 10)], limits)).toEqual([]);
  });
});

describe('mediaTypeOf', () => {
  test('never serves an executable type', () => {
    expect(mediaTypeOf('a.OGG')).toBe('audio/ogg');
    expect(mediaTypeOf('a.mbm')).toBe('text/plain');
    expect(mediaTypeOf('a.bmc')).toBe('text/plain');
    expect(mediaTypeOf('a.BMD')).toBe('text/plain');
    expect(mediaTypeOf('x.svg')).toBe('application/octet-stream');
    expect(mediaTypeOf('x.html')).toBe('application/octet-stream');
  });

  test.each(['bga.mpg', 'bga.mpeg', 'bga.m1v', 'bga.M2V'])('serves %s as MPEG video', (path) => {
    expect(mediaTypeOf(path)).toBe('video/mpeg');
  });
});

describe('planBundlesBeforeReplaced', () => {
  const limits = { fileMaxBytes: 10, bundleMaxBytes: 16 };
  const file = (n: number, size: number) => ({ sha256: sha(n), size });
  const files = [file(1, 8), file(2, 8), file(3, 6), file(4, 4), file(5, 9), file(6, 9)];

  test('plans every bundle when no file is replaced', () => {
    expect(planBundlesBeforeReplaced(files, () => false, limits)).toEqual(planBundles(files, limits));
  });

  test('keeps the bundles closed before the first replaced file', () => {
    // The third bundle is open at the last file, and the second closes at the fifth.
    expect(planBundlesBeforeReplaced(files, (index) => index === 5, limits)).toEqual([
      [file(1, 8), file(2, 8)],
      [file(3, 6), file(4, 4)],
    ]);
    expect(planBundlesBeforeReplaced(files, (index) => index === 4, limits)).toEqual([[file(1, 8), file(2, 8)]]);
    expect(planBundlesBeforeReplaced(files, (index) => index === 3, limits)).toEqual([[file(1, 8), file(2, 8)]]);
    // The first bundle would close at the third file, which is not reached.
    expect(planBundlesBeforeReplaced(files, (index) => index === 2, limits)).toEqual([]);
    expect(planBundlesBeforeReplaced(files, (index) => index === 0, limits)).toEqual([]);
  });

  test('stops at a replaced file too large to be bundled itself', () => {
    const withLarge = [file(1, 8), file(2, 8), file(7, 11), file(3, 6), file(4, 4), file(5, 9)];
    expect(planBundlesBeforeReplaced(withLarge, (index) => index === 2, limits)).toEqual([]);
    expect(planBundlesBeforeReplaced(withLarge, (index) => index === 3, limits)).toEqual([]);
    expect(planBundlesBeforeReplaced(withLarge, (index) => index === 4, limits)).toEqual([[file(1, 8), file(2, 8)]]);
  });

  test('delivers a chart whose missing sounds were accepted, and counts them', () => {
    const base = input({});
    const charts = base.report.charts.map((chart) => ({ ...chart, resolutionComplete: true }));
    const { manifest, excludedCharts } = buildManifest({ ...base, report: { ...base.report, charts } });
    expect(excludedCharts).toEqual([]);
    expect(manifest.charts.map((chart) => chart.missingSoundCount)).toEqual([undefined, 1]);
    expect(manifest.profiles[0]!.chartIds).toEqual(manifest.charts.map((chart) => chart.chartId));
  });
});
