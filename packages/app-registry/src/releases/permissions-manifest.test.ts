import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import { changeableUsesOf, downloadConversions, ownBundles, permissionsManifest } from './permissions-manifest.ts';

const CHART = 'a'.repeat(64);
const KICK = 'b'.repeat(64);
const BORROWED = 'c'.repeat(64);
const OGG = 'd'.repeat(64);
const BUNDLE = 'e'.repeat(64);
const base = 'https://files.example/releases/r1/';
const blob = (sha256: string, mediaType = 'audio/wav') => ({
  sha256,
  size: 4,
  mediaType,
  url: `${base}files/${sha256}`,
});
const contentOrigin = 'https://files.example';
const closed = { originalDownload: false, bemuseDistribution: false };
const open = { originalDownload: true, bemuseDistribution: true };

const original = { id: 'native-original', kind: 'original', assets: [{ sourcePath: 'k.wav', blob: blob(KICK) }] };
const web = {
  id: 'native-web',
  kind: 'optimized',
  conversion: { recipeId: 'bemuse-ogg-0' },
  bundles: [{ id: 'bundle-0001', blob: blob(BUNDLE) }],
  assets: [
    {
      sourcePath: 'k.wav',
      bundleSlice: { bundleId: 'bundle-0001', offset: 7, length: 9, sha256: OGG, mediaType: 'audio/ogg' },
    },
    { sourcePath: 'main.wav', blob: { ...blob(BORROWED), url: 'https://files.example/releases/main/files/c' } },
  ],
};

const manifest = (profiles: readonly object[], rights = open) =>
  ({
    releaseId: 'r1',
    rights: { webPlayback: true, derivatives: true, ...rights },
    sourceFiles: [
      { path: 'a.bms', ...blob(CHART, 'text/plain') },
      { path: 'k.wav', ...blob(KICK), ...(rights.originalDownload ? {} : { url: undefined }) },
      { path: 'main.wav', sha256: BORROWED, size: 4, mediaType: 'audio/wav' },
    ],
    charts: [{ chartId: 'c1', sourcePath: 'a.bms', sha256: CHART }],
    profiles,
    ...(rights.originalDownload
      ? {
          distributions: {
            originalArchive: blob('1'.repeat(64), 'application/zip'),
            compactArchive: blob('2'.repeat(64), 'application/zip'),
            bemuse: { manifestURL: `${base}bemuse/bemuse-song.json`, chartIds: ['c1'] },
          },
        }
      : {}),
  }) as unknown as BMSReleaseManifestV0;

describe('permissionsManifest', () => {
  test('ends the downloads: no ZIP, no URL beside the charts, and no profile of the originals', () => {
    const before = manifest([original, web]);
    const after = permissionsManifest(before, { ...open, originalDownload: false }, { contentOrigin });
    expect(after.rights).toEqual({ ...before.rights, originalDownload: false });
    expect(after.sourceFiles.map(({ path, url }) => [path, url])).toEqual([
      ['a.bms', `${base}files/${CHART}`],
      ['k.wav', undefined],
      ['main.wav', undefined],
    ]);
    // Every file stays described: what the Registry keeps follows from it (`src/gc/marks.ts`).
    expect(after.sourceFiles[1]!.sha256).toBe(KICK);
    expect(after.profiles).toEqual([web]);
    expect(after.distributions).toEqual({ bemuse: before.distributions!.bemuse });
    expect(before.distributions!.originalArchive).toBeDefined();
  });

  test('keeps the play of a Release that has only the originals, as files passed through', () => {
    const after = permissionsManifest(manifest([original]), closed, { contentOrigin });
    expect(after.profiles).toMatchObject([{ id: 'native-web', kind: 'optimized', assets: original.assets }]);
    expect(after.profiles[0]!.conversion).toBeDefined();
    expect(after.distributions).toBeUndefined();
  });

  test('allows both with what was made, and gives no URL to a file borrowed from the main BMS', () => {
    const made = {
      originalArchive: { ...blob('3'.repeat(64)), url: 'files/3' },
      bemuse: { manifestURL: 'bemuse/bemuse-song.json', chartIds: ['c1'] },
    };
    const before = manifest([web], closed);
    const after = permissionsManifest(before, open, { contentOrigin, made, borrowed: new Set(['main.wav']) });
    expect(after.sourceFiles.map((file) => file.url)).toEqual([
      `${base}files/${CHART}`,
      `${base}files/${KICK}`,
      undefined,
    ]);
    expect(after.distributions).toEqual({
      originalArchive: { ...made.originalArchive, url: `${base}files/3` },
      bemuse: { manifestURL: `${base}bemuse/bemuse-song.json`, chartIds: ['c1'] },
    });
    // What a play loads is the same.
    expect(after.profiles).toBe(before.profiles);
  });

  test('changes nothing where the uses stay', () => {
    const before = manifest([original, web]);
    expect(permissionsManifest(before, changeableUsesOf(before.rights), { contentOrigin })).toEqual(before);
  });
});

test('downloadConversions finds what the download profile converted, and nothing it passes through', () => {
  expect([...downloadConversions(manifest([original, web]))]).toEqual([
    [KICK, { sha256: OGG, size: 9, mediaType: 'audio/ogg' }],
  ]);
  expect(downloadConversions(manifest([original])).size).toBe(0);
});

test("ownBundles gives the Release's bundles, not those of the main BMS", () => {
  const main = { id: 'base-1', blob: { ...blob(BORROWED), url: 'https://files.example/releases/main/files/c' } };
  const bundles = ownBundles(manifest([{ ...web, bundles: [...web.bundles, main] }]));
  expect(bundles).toEqual([{ sha256: BUNDLE, size: 4, offsets: new Map([[OGG, 7]]) }]);
});
