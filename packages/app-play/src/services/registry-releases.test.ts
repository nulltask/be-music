import { md5HexOfBytes, remoteBytesOf, remoteDownloads } from '@be-music/player-browser/collection';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  BundleReader,
  PLAYER_RELEASE_CAPABILITIES,
  playerReleaseCapabilities,
  readRegistryReleaseFiles,
  readRegistryReleaseSummary,
  registryReleaseFolder,
  planReleaseReads,
  releaseFingerprintMismatches,
  verifyReleaseFileBytes,
} from './registry-releases.ts';

const MANIFEST_URL = 'https://registry.example.com/v0/releases/r/manifest.json';
const encode = (text: string) => new TextEncoder().encode(text);
const CHART = encode('#TITLE Example\n#WAV01 kick.wav\n');
const KICK = encode('RIFF-kick');
const SNARE = encode('RIFF-snare');
const BUNDLE = new Uint8Array([...KICK, ...SNARE]);
// Node has no audio context to probe Ogg Opus with, so the tests name the capabilities of a browser that has it.
const ALL = PLAYER_RELEASE_CAPABILITIES;
const FINGERPRINT = `bmfp0:${'d'.repeat(64)}`;

function descriptor(bytes: Uint8Array, url: string, mediaType = 'audio/wav') {
  return { sha256: sha256HexOfBytes(bytes), size: bytes.length, mediaType, url };
}

function manifest(): BMSReleaseManifestV0 {
  const chartId = '018bcfe5-6800-7000-8000-000000000001';
  return {
    schemaVersion: '0.0.0',
    issuer: 'https://registry.example.com',
    distributionId: '018bcfe5-6800-7000-8000-000000000002',
    trackId: '018bcfe5-6800-7000-8000-000000000003',
    releaseId: '018bcfe5-6800-7000-8000-0000000000aa',
    revision: 1,
    publishedAt: '2026-12-07T00:00:00Z',
    publisher: { id: '018bcfe5-6800-7000-8000-000000000005', kind: 'artist', name: 'Artist' },
    track: { title: 'Song/Title', artist: 'Artist', credits: [] },
    rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
    sourceFiles: [
      { path: 'song/7key.bms', role: 'chart', ...descriptor(CHART, 'files/chart', 'text/plain') },
      { path: 'song/kick.wav', role: 'audio', ...descriptor(KICK, 'files/kick') },
      { path: 'song/snare.wav', role: 'audio', ...descriptor(SNARE, 'files/snare') },
    ],
    charts: [
      {
        chartId,
        format: 'bms',
        sourcePath: 'song/7key.bms',
        sha256: sha256HexOfBytes(CHART),
        md5: md5HexOfBytes(CHART),
        chartFingerprint: FINGERPRINT,
        encoding: 'shift_jis',
        mode: '7',
        title: 'Example',
        features: [],
        requiredCapabilities: ['bms'],
        assetRefs: ['song/kick.wav', 'song/snare.wav'],
        resolutionComplete: true,
      },
    ],
    profiles: [
      {
        id: 'native-original',
        kind: 'original',
        chartIds: [chartId],
        requiredCapabilities: ['bms'],
        assets: [
          { sourcePath: 'song/kick.wav', blob: descriptor(KICK, 'files/kick') },
          { sourcePath: 'song/snare.wav', blob: descriptor(SNARE, 'files/snare') },
        ],
      },
      {
        id: 'native-web',
        kind: 'optimized',
        chartIds: [chartId],
        requiredCapabilities: ['bms', 'audio-opus'],
        bundles: [{ id: 'audio', blob: descriptor(BUNDLE, 'bundles/audio', 'application/octet-stream') }],
        assets: [
          {
            sourcePath: 'song/kick.wav',
            bundleSlice: {
              bundleId: 'audio',
              offset: 0,
              length: KICK.length,
              sha256: sha256HexOfBytes(KICK),
              mediaType: 'audio/wav',
            },
          },
          {
            sourcePath: 'song/snare.wav',
            bundleSlice: {
              bundleId: 'audio',
              offset: KICK.length,
              length: SNARE.length,
              sha256: sha256HexOfBytes(SNARE),
              mediaType: 'audio/wav',
            },
          },
        ],
      },
    ],
  };
}

function fakeRegistry(
  document: unknown,
  options: { overrides?: Record<string, Uint8Array>; ignoreRange?: boolean } = {},
) {
  const routes: Record<string, Uint8Array> = {
    [MANIFEST_URL]: encode(JSON.stringify(document)),
    'https://registry.example.com/v0/releases/r/files/chart': CHART,
    'https://registry.example.com/v0/releases/r/files/kick': KICK,
    'https://registry.example.com/v0/releases/r/files/snare': SNARE,
    'https://registry.example.com/v0/releases/r/bundles/audio': BUNDLE,
    ...options.overrides,
  };
  const requested: string[] = [];
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const range = new Headers(init?.headers).get('Range');
    requested.push(range === null ? url : `${url} ${range}`);
    const body = routes[url];
    if (body === undefined) return new Response('missing', { status: 404 });
    const match = range === null ? null : /^bytes=(\d+)-(\d+)$/.exec(range);
    if (match !== null && !options.ignoreRange) {
      return new Response(body.slice(Number(match[1]), Number(match[2]) + 1), { status: 206 });
    }
    return new Response(new Uint8Array(body));
  };
  return { fetch, requested };
}

async function bytesOf(file: { arrayBuffer(): Promise<ArrayBuffer> }): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

const localStorageStub = (globalThis as { localStorage?: Storage }).localStorage;

describe('BundleReader', () => {
  test('drops a bundle after it was last read, and a failed fetch at once', async () => {
    vi.useFakeTimers();
    try {
      let fetches = 0;
      let fail = true;
      const reader = new BundleReader(async () => {
        fetches += 1;
        if (fail) throw new Error('offline');
        return BUNDLE;
      }, 1000);
      await expect(reader.slice('b', 0, 9)).rejects.toThrow('offline');
      fail = false;
      expect(await reader.slice('b', 0, 9)).toEqual(KICK);
      vi.advanceTimersByTime(999);
      expect(await reader.slice('b', 9, 10)).toEqual(SNARE);
      expect(fetches).toBe(2);
      await expect(reader.slice('b', 9, 11)).rejects.toThrow('too few');
      vi.advanceTimersByTime(1000);
      await reader.slice('b', 0, 9);
      expect(fetches).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('readRegistryReleaseFiles', () => {
  test.each(['http://example.com/data', 'https://127.0.0.1/file', 'https://cdn.example.com/blob?access_token=private'])(
    'refuses an invalid URL before a release or proxy request for %s',
    async (url) => {
      const registry = fakeRegistry(manifest());
      const options = { fetch: registry.fetch, pageHref: 'https://play.be-music.app/' };
      await expect(readRegistryReleaseFiles(url, options)).rejects.toMatchObject({ kind: 'invalid' });
      await expect(readRegistryReleaseSummary(url, options)).rejects.toMatchObject({ kind: 'invalid' });
      expect(registry.requested).toEqual([]);
    },
  );

  test('validates resolved bundle URLs before requesting even the chart', async () => {
    const document = manifest();
    document.profiles[1]!.bundles![0]!.blob.url = 'https://127.0.0.1/audio';
    const registry = fakeRegistry(document);
    await expect(
      readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch, capabilities: ALL }),
    ).rejects.toMatchObject({ kind: 'invalid' });
    expect(registry.requested).toEqual([MANIFEST_URL]);
  });

  test('stops oversized manifests before parsing, proxy retry or chart requests', async () => {
    for (const read of [readRegistryReleaseSummary, readRegistryReleaseFiles]) {
      const fetch = vi.fn(
        async () => new Response('{}', { headers: { 'content-length': String(8 * 1024 * 1024 + 1) } }),
      );
      await expect(read(MANIFEST_URL, { fetch, pageHref: 'https://play.be-music.app/' })).rejects.toThrow(
        /larger than/,
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  test('keeps credentials and the referrer out of manifest, chart and deferred asset requests', async () => {
    const registry = fakeRegistry(manifest());
    const fetch = vi.fn(registry.fetch);
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch, capabilities: ALL });
    await bytesOf(release.files[1]!);
    expect(fetch.mock.calls).toHaveLength(3);
    for (const [, init] of fetch.mock.calls)
      expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  });

  test('lists the optimized profile and fetches a bundle whole, once for all of its slices', async () => {
    const registry = fakeRegistry(manifest());
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch, capabilities: ALL });
    expect(release.profileId).toBe('native-web');
    expect(release.folder).toBe('Be-Music Registry/Artist - Song Title [000000aa]');
    expect(release.files.map((file) => file.webkitRelativePath)).toEqual([
      `${release.folder}/song/7key.bms`,
      `${release.folder}/song/kick.wav`,
      `${release.folder}/song/snare.wav`,
    ]);
    expect(release.chartFingerprints).toEqual(new Map([[`${release.folder}/song/7key.bms`, FINGERPRINT]]));
    expect(release.skipped).toEqual([]);
    // Assets are fetched only as the library opens them.
    expect(registry.requested).toEqual([MANIFEST_URL, 'https://registry.example.com/v0/releases/r/files/chart']);
    const [kick, snare] = await Promise.all([bytesOf(release.files[1]!), bytesOf(release.files[2]!)]);
    expect(kick).toEqual(KICK);
    expect(snare).toEqual(SNARE);
    expect(registry.requested.slice(2)).toEqual(['https://registry.example.com/v0/releases/r/bundles/audio']);
  });

  test('lists a .bmd chart’s SoundFont at the path the chart names, with the bytes the profile delivers', async () => {
    const chartBytes = encode('#TITLE Synth\n#SOUNDFONT Font.sf2\n#WAV01 P0 N60\n#00111:01\n');
    // The browser profile delivers the font compressed (an SFe bank) under the path the chart names.
    const sfe = encode('RIFF-sfe');
    const sample = manifest();
    const chart = sample.charts[0]!;
    Object.assign(chart, {
      format: 'bmd',
      sourcePath: 'song/synth.bmd',
      sha256: sha256HexOfBytes(chartBytes),
      md5: md5HexOfBytes(chartBytes),
      assetRefs: ['song/font.sf2'],
    });
    sample.sourceFiles[0] = {
      path: 'song/synth.bmd',
      role: 'chart',
      ...descriptor(chartBytes, 'files/chart', 'text/plain'),
    };
    sample.sourceFiles.push({ path: 'song/font.sf2', role: 'other', ...descriptor(encode('RIFF-sf2'), 'files/sf2') });
    sample.profiles = [
      {
        id: 'native-web-opus',
        kind: 'optimized',
        chartIds: [chart.chartId],
        requiredCapabilities: ['bms'],
        assets: [{ sourcePath: 'song/font.sf2', blob: descriptor(sfe, 'files/sfe', 'application/octet-stream') }],
      },
    ];
    const registry = fakeRegistry(sample, {
      overrides: {
        'https://registry.example.com/v0/releases/r/files/chart': chartBytes,
        'https://registry.example.com/v0/releases/r/files/sfe': sfe,
      },
    });
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch, capabilities: ALL });
    expect(release.files.map((file) => file.webkitRelativePath)).toEqual([
      `${release.folder}/song/synth.bmd`,
      `${release.folder}/song/font.sf2`,
    ]);
    expect(await bytesOf(release.files[1]!)).toEqual(sfe);
  });

  test('checks the manifest promised by a catalog before reading any chart', async () => {
    const sample = manifest();
    const registry = fakeRegistry(sample);
    await expect(
      readRegistryReleaseFiles(MANIFEST_URL, {
        fetch: registry.fetch,
        capabilities: ALL,
        expectedRelease: {
          issuer: sample.issuer,
          releaseId: sample.releaseId,
          manifestDigest: 'a'.repeat(64),
        },
      }),
    ).rejects.toThrow('does not match the catalog release');
    expect(registry.requested).toEqual([MANIFEST_URL]);
  });

  test.each([false, true])('reads one small slice with Range, server ignores Range: %s', async (ignoreRange) => {
    const document = manifest();
    const chart = document.charts[0]!;
    chart.assetRefs = ['song/snare.wav'];
    const body = new Uint8Array(128);
    body.set(BUNDLE);
    document.profiles[1]!.bundles![0]!.blob = descriptor(body, 'bundles/audio', 'application/octet-stream');
    const bundleURL = 'https://registry.example.com/v0/releases/r/bundles/audio';
    const registry = fakeRegistry(document, { overrides: { [bundleURL]: body }, ignoreRange });
    const release = await readRegistryReleaseFiles(MANIFEST_URL, {
      fetch: registry.fetch,
      capabilities: ALL,
      chartIds: [chart.chartId],
    });
    expect(release.files.map(({ name }) => name)).toEqual(['7key.bms', 'snare.wav']);
    const before = remoteDownloads.loadedBytes;
    expect(await bytesOf(release.files[1]!)).toEqual(SNARE);
    expect(registry.requested.slice(2)).toEqual([`${bundleURL} bytes=${KICK.length}-${BUNDLE.length - 1}`]);
    expect(remoteDownloads.loadedBytes - before).toBe(ignoreRange ? body.length : SNARE.length);
  });

  test('says what its assets download, and counts the bytes as they arrive', async () => {
    const registry = fakeRegistry(manifest());
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch });
    // The chart is already in memory; the two sounds are still to download.
    expect(remoteBytesOf(release.files)).toBe(KICK.length + SNARE.length);
    const before = remoteDownloads.loadedBytes;
    await Promise.all([bytesOf(release.files[1]!), bytesOf(release.files[2]!)]);
    expect(remoteDownloads.loadedBytes - before).toBe(BUNDLE.length);
  });

  test('asks the Registry first even when its origin was learned to need the proxy', async () => {
    const registry = fakeRegistry(manifest());
    localStorageStub?.setItem('be-music.bemuse-proxied-origins', JSON.stringify(['https://registry.example.com']));
    await readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch, pageHref: 'https://play.example/' });
    expect(registry.requested[0]).toBe(MANIFEST_URL);
  });

  test('falls back to the original profile for a player without the optimized one’s capabilities', async () => {
    const registry = fakeRegistry(manifest());
    const release = await readRegistryReleaseFiles(MANIFEST_URL, {
      fetch: registry.fetch,
      capabilities: new Set(['bms']),
    });
    expect(release.profileId).toBe('native-original');
    expect(await bytesOf(release.files[1]!)).toEqual(KICK);
  });

  test('leaves out a chart whose bytes do not match and refuses an asset that does not', async () => {
    const registry = fakeRegistry(manifest(), {
      overrides: {
        'https://registry.example.com/v0/releases/r/files/chart': encode('#TITLE Other\n#WAV01 kick.wav\n'),
        'https://registry.example.com/v0/releases/r/bundles/audio': new Uint8Array([...KICK, ...encode('RIFF-SNARE')]),
      },
    });
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch: registry.fetch, capabilities: ALL });
    expect(release.skipped).toEqual([
      { path: 'song/7key.bms', reason: expect.stringContaining('expected 31 bytes, got 29') },
    ]);
    expect(release.files.map((file) => file.name)).toEqual(['kick.wav', 'snare.wav']);
    await expect(bytesOf(release.files[1]!)).rejects.toThrow('SHA-256 does not match');
  });

  test('requires web playback rights even when original downloads are allowed', async () => {
    const release = manifest();
    const server = fakeRegistry({
      ...release,
      rights: { ...release.rights, webPlayback: false, originalDownload: true },
    });
    await expect(readRegistryReleaseSummary(MANIFEST_URL, { fetch: server.fetch })).rejects.toMatchObject({
      kind: 'taken-down',
    });
    await expect(
      readRegistryReleaseFiles(MANIFEST_URL, { fetch: server.fetch, capabilities: ALL }),
    ).rejects.toMatchObject({ kind: 'taken-down' });
    expect(server.requested).toEqual([MANIFEST_URL, MANIFEST_URL]);
  });

  test('says why a manifest is refused', async () => {
    const broken = { ...manifest(), schemaVersion: '2.0.0' };
    await expect(readRegistryReleaseFiles(MANIFEST_URL, { fetch: fakeRegistry(broken).fetch })).rejects.toThrow(
      'UNSUPPORTED_MANIFEST_VERSION /schemaVersion',
    );
  });

  test('says which capabilities no profile is played without', async () => {
    await expect(
      readRegistryReleaseFiles(MANIFEST_URL, { fetch: fakeRegistry(manifest()).fetch, capabilities: new Set() }),
    ).rejects.toThrow('native-original needs bms; native-web needs bms, audio-opus');
  });
});

describe('verifyReleaseFileBytes', () => {
  const file = {
    path: 'a.bms',
    role: 'chart' as const,
    ...descriptor(CHART, 'https://x/a', 'text/plain'),
  };

  test('checks size, SHA-256 and MD5', async () => {
    await expect(verifyReleaseFileBytes({ ...file, md5: md5HexOfBytes(CHART) }, CHART)).resolves.toBeUndefined();
    await expect(verifyReleaseFileBytes(file, CHART.subarray(1))).rejects.toThrow('bytes');
    await expect(verifyReleaseFileBytes({ ...file, sha256: '0'.repeat(64) }, CHART)).rejects.toThrow('SHA-256');
    await expect(verifyReleaseFileBytes({ ...file, md5: '0'.repeat(32) }, CHART)).rejects.toThrow('MD5');
  });
});

describe('registryReleaseFolder', () => {
  test('names the folder after the track, keeping separators out', () => {
    expect(registryReleaseFolder(manifest())).toBe('Be-Music Registry/Artist - Song Title [000000aa]');
  });
});

describe('releaseFingerprintMismatches', () => {
  test('reports charts whose fingerprint differs, matching paths without case or by their end', () => {
    const expected = new Map([
      ['Be-Music Registry/A/song/7key.bms', 'bmfp0:a'],
      ['Be-Music Registry/A/song/14key.bms', 'bmfp0:b'],
    ]);
    expect(
      releaseFingerprintMismatches(expected, [
        { chartPath: 'be-music registry/a/song/7key.bms', fingerprint: 'bmfp0:a' },
        { chartPath: 'song/14key.bms', fingerprint: undefined },
        { chartPath: 'other/7key.bms', fingerprint: 'bmfp0:z' },
      ]),
    ).toEqual([{ chartPath: 'song/14key.bms', expected: 'bmfp0:b', actual: undefined }]);
  });

  test('takes the first of several expected paths with the same end', () => {
    const expected = new Map([
      ['A/song/7key.bms', 'bmfp0:a'],
      ['B/song/7key.bms', 'bmfp0:b'],
    ]);
    expect(releaseFingerprintMismatches(expected, [{ chartPath: '7key.bms', fingerprint: 'bmfp0:a' }])).toEqual([]);
    expect(releaseFingerprintMismatches(expected, [{ chartPath: 'key.bms', fingerprint: 'bmfp0:z' }])).toEqual([]);
  });
});

describe('playerReleaseCapabilities', () => {
  test('drops audio-opus, and nothing else, where Ogg Opus does not decode', async () => {
    expect(await playerReleaseCapabilities(async () => 1920)).toEqual(PLAYER_RELEASE_CAPABILITIES);
    const without = await playerReleaseCapabilities(async () => Promise.reject(new Error('no')));
    expect(without.has('audio-opus')).toBe(false);
    expect([...without].sort()).toEqual([...PLAYER_RELEASE_CAPABILITIES].filter((c) => c !== 'audio-opus').sort());
  });

  test('a browser without Ogg Opus plays the profile after the Opus one', async () => {
    const withOpus = manifest();
    const [first] = withOpus.profiles;
    withOpus.profiles = [
      { ...first!, id: 'native-web-opus', kind: 'optimized', requiredCapabilities: ['audio-opus'] },
      { ...first!, id: 'native-web', kind: 'optimized', requiredCapabilities: [] },
    ];
    const read = async (capabilities: ReadonlySet<string>) =>
      (await readRegistryReleaseFiles(MANIFEST_URL, { fetch: fakeRegistry(withOpus).fetch, capabilities })).profileId;
    expect(await read(await playerReleaseCapabilities(async () => 1920))).toBe('native-web-opus');
    expect(await read(await playerReleaseCapabilities(async () => 0))).toBe('native-web');
  });
});

describe('planReleaseReads', () => {
  const slice = (url: string, length: number) => ({ url, range: { offset: 0, length } });
  const sizes = new Map([
    ['one', 100],
    ['two', 100],
  ]);

  test('reads the one small slice an opened chart needs of a bundle alone', () => {
    const files = [slice('one', 25), slice('two', 5), slice('two', 5), { url: 'file' }];
    expect(files.map(planReleaseReads(files, sizes, true))).toEqual(['range', 'bundle', 'bundle', 'whole']);
  });

  test('reads the bundle for a larger slice, and for every slice of a whole release', () => {
    const files = [slice('one', 26)];
    expect(files.map(planReleaseReads(files, sizes, true))).toEqual(['bundle']);
    expect([slice('one', 1)].map(planReleaseReads(files, sizes, false))).toEqual(['bundle']);
  });
});

describe('a release read for the chart a link opens on', () => {
  const ANOTHER = encode('#TITLE Another\n#WAV01 kick.wav\n');
  const FIRST_URL = 'https://registry.example.com/v0/releases/r/files/chart';
  const SECOND_URL = 'https://registry.example.com/v0/releases/r/files/another';
  const SECOND_ID = '018bcfe5-6800-7000-8000-000000000011';

  /** The release above with a second chart, in the original profile alone. */
  function twoCharts() {
    const document = manifest();
    const [first] = document.charts;
    const [original] = document.profiles;
    document.sourceFiles.push({
      path: 'song/another.bms',
      role: 'chart',
      ...descriptor(ANOTHER, 'files/another', 'text/plain'),
    });
    document.charts.push({
      ...first!,
      chartId: SECOND_ID,
      sourcePath: 'song/another.bms',
      sha256: sha256HexOfBytes(ANOTHER),
      md5: md5HexOfBytes(ANOTHER),
    });
    document.profiles = [{ ...original!, chartIds: [first!.chartId, SECOND_ID] }];
    return { document, firstId: first!.chartId, original: original! };
  }

  /** Reads `document` for a link, its files answered but for those of `statuses`. */
  async function open(
    document: BMSReleaseManifestV0,
    chartId?: string,
    statuses: Record<string, number> = {},
    capabilities = ALL,
  ) {
    const { fetch } = fakeRegistry(document, { overrides: { [SECOND_URL]: ANOTHER } });
    const release = await readRegistryReleaseFiles(MANIFEST_URL, {
      fetch: async (url, init) =>
        statuses[url] === undefined ? fetch(url, init) : new Response('', { status: statuses[url] }),
      capabilities,
      opening: chartId === undefined ? {} : { chartId },
    });
    return {
      profile: release.profileId,
      charts: release.files.map(({ name }) => name).filter((name) => name.endsWith('.bms')),
    };
  }

  test('throws why the chart named could not be read, and does without another', async () => {
    const { document, firstId } = twoCharts();
    await expect(open(document, SECOND_ID, { [SECOND_URL]: 503 })).rejects.toMatchObject({ status: 503 });
    await expect(open(document, SECOND_ID, { [SECOND_URL]: 404 })).rejects.toMatchObject({ status: 404 });
    expect((await open(document, firstId, { [SECOND_URL]: 503 })).charts).toEqual(['7key.bms']);
  });

  test('without a name, passes over a first chart that is gone, but not one that may be there on another try', async () => {
    const { document } = twoCharts();
    await expect(open(document, undefined, { [FIRST_URL]: 503 })).rejects.toMatchObject({ status: 503 });
    expect((await open(document, undefined, { [FIRST_URL]: 404 })).charts).toEqual(['another.bms']);
    await expect(open(document, undefined, { [FIRST_URL]: 404, [SECOND_URL]: 404 })).rejects.toMatchObject({
      status: 404,
    });
  });

  test('takes the profile that delivers the chart named', async () => {
    const { document, firstId, original } = twoCharts();
    document.profiles = [
      { ...original, chartIds: [firstId] },
      { ...original, id: 'second', chartIds: [SECOND_ID] },
    ];
    expect(await open(document, SECOND_ID)).toEqual({ profile: 'second', charts: ['another.bms'] });
    expect(await open(document, firstId)).toEqual({ profile: 'native-original', charts: ['7key.bms'] });
    document.profiles.pop();
    await expect(open(document, SECOND_ID)).rejects.toMatchObject({ kind: 'not-found' });
  });

  test('opens a chart without Opus of a release that needs it for another', async () => {
    const { document, firstId } = twoCharts();
    Object.assign(document.profiles[0]!, {
      requiredCapabilities: ['audio-opus', 'bms'],
      chartCapabilities: { [firstId]: ['audio-opus'], [SECOND_ID]: [] },
    });
    const withoutOpus = new Set([...ALL].filter((capability) => capability !== 'audio-opus'));
    expect((await open(document, SECOND_ID, {}, withoutOpus)).charts).toEqual(['another.bms']);
    await expect(open(document, firstId, {}, withoutOpus)).rejects.toMatchObject({ kind: 'unsupported' });
    // Where the whole release plays, all of it is read.
    expect((await open(document, SECOND_ID)).charts).toEqual(['7key.bms', 'another.bms']);
  });

  test('leaves out any chart that cannot be read when no link opens on it', async () => {
    const { document } = twoCharts();
    const { fetch } = fakeRegistry(document);
    const release = await readRegistryReleaseFiles(MANIFEST_URL, { fetch, capabilities: ALL });
    expect(release.skipped.map(({ path }) => path)).toEqual(['song/another.bms']);
  });
});
