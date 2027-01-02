import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import { attachmentDisposition, bemuseFileMediaType, etagMatches, parseByteRange } from './delivery.ts';
import { releaseBlobsOf, stampReleaseManifest, trackSearchText } from './stamp.ts';

const SHA = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

const prepared = {
  schemaVersion: '0.0.0',
  issuer: 'https://registry.example',
  distributionId: 'd0',
  trackId: 't0',
  releaseId: 'r0',
  revision: 1,
  publishedAt: '2026-01-01T00:00:00.000Z',
  publisher: { id: 'p', kind: 'artist', name: 'P' },
  track: { title: 'T', artist: 'A', credits: [] },
  rights: { webPlayback: true, originalDownload: false, derivatives: true, bemuseDistribution: true },
  sourceFiles: [
    { path: 'a.bms', role: 'chart', sha256: SHA, size: 3, mediaType: 'text/plain', url: `files/${SHA}` },
    { path: 'k.wav', role: 'audio', sha256: OTHER, size: 4, mediaType: 'audio/wav' },
  ],
  charts: [{ chartId: 'c-new', sourcePath: 'a.bms', sha256: SHA }],
  profiles: [
    {
      id: 'native-web',
      kind: 'optimized',
      chartIds: ['c-new'],
      requiredCapabilities: [],
      assets: [
        { sourcePath: 'k.wav', blob: { sha256: OTHER, size: 4, mediaType: 'audio/wav', url: `files/${OTHER}` } },
      ],
    },
  ],
  distributions: { bemuse: { manifestURL: 'bemuse/bemuse-song.json', chartIds: ['c-new'] } },
} as unknown as BMSReleaseManifestV0;

const stamp = {
  distributionId: 'd1',
  trackId: 't1',
  releaseId: 'r1',
  revision: 2,
  publishedAt: '2026-12-07T00:00:00.000Z',
  contentOrigin: 'https://files.example',
};

describe('stampReleaseManifest', () => {
  test('fixes the IDs and rebases relative URLs onto the Release path', () => {
    const manifest = stampReleaseManifest(prepared, stamp);
    expect(manifest).toMatchObject({ distributionId: 'd1', trackId: 't1', releaseId: 'r1', revision: 2 });
    expect(manifest.sourceFiles[0]!.url).toBe(`https://files.example/releases/r1/files/${SHA}`);
    expect(manifest.sourceFiles[1]!.url).toBeUndefined();
    expect(manifest.profiles[0]!.assets[0]!.blob!.url).toBe(`https://files.example/releases/r1/files/${OTHER}`);
    expect(manifest.distributions!.bemuse!.manifestURL).toBe(
      'https://files.example/releases/r1/bemuse/bemuse-song.json',
    );
  });

  test('uses root-relative URLs without a content origin, and keeps absolute ones', () => {
    const local = stampReleaseManifest(prepared, { ...stamp, contentOrigin: '' });
    expect(local.sourceFiles[0]!.url).toBe(`/releases/r1/files/${SHA}`);
    const absolute = stampReleaseManifest(local, { ...stamp, releaseId: 'r2' });
    expect(absolute.sourceFiles[0]!.url).toBe(`/releases/r1/files/${SHA}`);
  });

  test('carries chart IDs of earlier Releases everywhere they appear', () => {
    const manifest = stampReleaseManifest(prepared, { ...stamp, chartIds: new Map([['c-new', 'c-old']]) });
    expect(manifest.charts[0]!.chartId).toBe('c-old');
    expect(manifest.profiles[0]!.chartIds).toEqual(['c-old']);
    expect(manifest.distributions!.bemuse!.chartIds).toEqual(['c-old']);
  });
});

describe('releaseBlobsOf', () => {
  test('lists every blob with a URL, once per role', () => {
    expect(releaseBlobsOf(prepared)).toEqual([
      { sha256: SHA, size: 3, role: 'source-chart', mediaType: 'text/plain' },
      { sha256: OTHER, size: 4, role: 'asset', mediaType: 'audio/wav' },
    ]);
  });
});

describe('trackSearchText', () => {
  test("adds the charts' subtitles, each once", () => {
    const subtitles = ['[ANOTHER]', '[HYPER]', '[ANOTHER]'];
    expect(trackSearchText({ title: 'Song', artist: 'Ann', subtitles })).toBe('song ann [another] [hyper]');
  });

  test('normalizes width, case and spaces', () => {
    expect(trackSearchText({ title: 'Ｓｏｎｇ  Ｏｎｅ', artist: 'ANN', genre: 'Tech\tno' })).toBe(
      'song one ann tech no',
    );
  });
});

describe('attachmentDisposition', () => {
  test('names the file in UTF-8, with an ASCII name beside it', () => {
    expect(attachmentDisposition('Song.zip')).toBe(`attachment; filename="Song.zip"; filename*=UTF-8''Song.zip`);
    expect(attachmentDisposition('曲 (A).zip')).toBe(
      `attachment; filename="_ (A).zip"; filename*=UTF-8''%E6%9B%B2%20%28A%29.zip`,
    );
  });

  test('keeps path separators, quotes and control characters out', () => {
    expect(attachmentDisposition('../a"b\\c\nd.zip')).toBe(
      `attachment; filename=".._a_b_c_d.zip"; filename*=UTF-8''.._a_b_c_d.zip`,
    );
    expect(attachmentDisposition('  ')).toBe(`attachment; filename="download"; filename*=UTF-8''download`);
  });
});

describe('parseByteRange', () => {
  test.each([
    [undefined, null],
    ['bytes=0-3', { offset: 0, length: 4 }],
    ['bytes=2-', { offset: 2, length: 8 }],
    ['bytes=5-100', { offset: 5, length: 5 }],
    ['bytes=-3', { offset: 7, length: 3 }],
    ['bytes=-30', { offset: 0, length: 10 }],
    ['bytes=10-', 'unsatisfiable'],
    ['bytes=-0', 'unsatisfiable'],
    ['bytes=4-2', null],
    ['bytes=0-1,4-5', null],
    ['items=0-1', null],
  ] as const)('%s of 10 bytes', (header, expected) => {
    expect(parseByteRange(header, 10)).toEqual(expected);
  });
});

describe('etagMatches', () => {
  test('matches a listed, weak or any ETag', () => {
    expect(etagMatches('"x", "y"', '"y"')).toBe(true);
    expect(etagMatches('W/"y"', '"y"')).toBe(true);
    expect(etagMatches('*', '"y"')).toBe(true);
    expect(etagMatches('"x"', '"y"')).toBe(false);
    expect(etagMatches(undefined, '"y"')).toBe(false);
  });
});

describe('bemuseFileMediaType', () => {
  test('types the files of an export and refuses other paths', () => {
    expect(bemuseFileMediaType('bemuse-song.json')).toBe('application/json; charset=utf-8');
    expect(bemuseFileMediaType('assets/ogg.1.bemuse')).toBe('application/octet-stream');
    expect(bemuseFileMediaType('A.BME')).toBe('text/plain');
    expect(bemuseFileMediaType('../manifest.json')).toBeUndefined();
    expect(bemuseFileMediaType('a//b.json')).toBeUndefined();
    expect(bemuseFileMediaType('a.wav')).toBeUndefined();
  });
});
