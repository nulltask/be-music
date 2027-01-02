import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';

/**
 * A Be-Music Registry the specs mock in the page: one release with two charts, a Package that lists it, and a Course of
 * its charts. The preview server's page carries no service origins, so the player reads the production Registry's
 * address, which {@link mockRegistry} answers; nothing reaches the network.
 */
export const REGISTRY = 'https://registry.be-music.app';

const id = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const hash = (algorithm: 'sha256' | 'md5', data: string | Buffer) => createHash(algorithm).update(data).digest('hex');

export const RELEASE_ID = id(1);
export const PACKAGE_ID = id(2);
export const COURSE_ID = id(3);
/** A release the Registry does not have. */
export const UNKNOWN_RELEASE_ID = id(404);

export const PACKAGE_NAME = 'Mock Package';
export const COURSE_NAME = 'Mock Grade';

const PUBLISHER = { id: id(4), kind: 'artist', name: 'Mock Artist' };
const TRACK = { title: 'Mock Track', artist: 'Mock Artist' };
const UPDATED_AT = '2026-12-01T00:00:00.000Z';

/** The release's charts, in the manifest's order. They name no sounds, so the charts are all the player fetches. */
export const CHARTS = ['First', 'Second'].map((name, index) => {
  const title = `Mock ${name}`;
  const lines = ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST Mock Artist', '#BPM 150', `#PLAYLEVEL ${index + 3}`];
  const notes = Array.from({ length: 4 }, (_, measure) => `#00${measure + 1}1${index + 1}:01010101`);
  const bytes = Buffer.from(`${[...lines, '', ...notes].join('\n')}\n`);
  return {
    chartId: id(10 + index),
    title,
    bytes,
    path: `mock/${name.toLowerCase()}.bms`,
    sha256: hash('sha256', bytes),
    md5: hash('md5', bytes),
  };
});

const MANIFEST_PATH = `/v0/releases/${RELEASE_ID}/manifest`;

const manifest = {
  schemaVersion: '0.0.0',
  issuer: REGISTRY,
  distributionId: id(5),
  trackId: id(6),
  releaseId: RELEASE_ID,
  revision: 1,
  publishedAt: UPDATED_AT,
  publisher: PUBLISHER,
  track: { ...TRACK, credits: [] },
  rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
  sourceFiles: CHARTS.map(({ path, sha256, bytes }) => ({
    path,
    role: 'chart',
    sha256,
    size: bytes.length,
    mediaType: 'text/plain',
    url: `/files/${sha256}`,
  })),
  charts: CHARTS.map(({ chartId, title, path, sha256, md5 }) => ({
    chartId,
    format: 'bms',
    sourcePath: path,
    sha256,
    md5,
    // Only compared with the fingerprint the player computes, for a warning in the log.
    chartFingerprint: `bmfp0:${sha256}`,
    encoding: 'shift_jis',
    mode: '7',
    title,
    features: [],
    requiredCapabilities: ['bms'],
    assetRefs: [],
    resolutionComplete: true,
  })),
  profiles: [
    {
      id: 'native-original',
      kind: 'original',
      chartIds: CHARTS.map(({ chartId }) => chartId),
      requiredCapabilities: ['bms'],
      assets: [],
    },
  ],
};

/** The RFC 8785 form of plain ASCII data such as the manifest above: its keys sorted, without whitespace. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`).join(',')}}`;
}

const catalogEntry = {
  trackId: manifest.trackId,
  distributionId: manifest.distributionId,
  releaseId: RELEASE_ID,
  manifestURL: MANIFEST_PATH,
  manifestDigest: hash('sha256', canonical(manifest)),
  ...TRACK,
  publisher: PUBLISHER,
  charts: CHARTS.map(({ chartId, title, path, sha256, md5 }, index) => ({
    chartId,
    format: 'bms',
    title,
    sourcePath: path,
    sha256,
    md5,
    chartFingerprint: `bmfp0:${sha256}`,
    mode: '7',
    requiredCapabilities: ['bms'],
    level: index + 3,
  })),
};

const catalogOf = (type: 'package' | 'track', targetId: string, name: string) => ({
  schemaVersion: '0.0.0',
  issuer: REGISTRY,
  target: { type, id: targetId, name },
  revision: 1,
  updatedAt: UPDATED_AT,
  entries: [catalogEntry],
});

const offeredPackage = {
  id: PACKAGE_ID,
  title: PACKAGE_NAME,
  owner: { name: PUBLISHER.name },
  catalogURL: `/v0/catalogs/package/${PACKAGE_ID}`,
};

const course = {
  id: COURSE_ID,
  name: COURSE_NAME,
  currentRevision: {
    revision: 1,
    courseFingerprint: hash('sha256', COURSE_NAME),
    definition: {
      name: COURSE_NAME,
      kind: 'grade',
      stages: CHARTS.map(({ sha256, md5, title }) => ({ sha256, md5, title })),
      constraints: ['grade'],
    },
  },
};

const JSON_ANSWERS: Readonly<Record<string, unknown>> = {
  [MANIFEST_PATH]: manifest,
  '/v0/tracks': {
    items: [{ id: manifest.trackId, distributionId: manifest.distributionId, release: { id: RELEASE_ID } }],
    nextCursor: null,
  },
  [`/v0/catalogs/package/${PACKAGE_ID}`]: catalogOf('package', PACKAGE_ID, PACKAGE_NAME),
  [`/v0/catalogs/track/${manifest.trackId}`]: catalogOf('track', manifest.trackId, TRACK.title),
  [`/v0/courses/${COURSE_ID}`]: course,
};

/** What {@link mockRegistry} answered, and how it answers from now on. */
export interface MockRegistry {
  /** How many chart files were fetched: both of the release's each time the player loads it. */
  fileReads(): number;
  /** Adds the mock Package to the Account's library, as another tab would. */
  subscribe(): void;
  /** Answers the release's manifest with this HTTP status until it is called with `undefined`. */
  failManifest(status: number | undefined): void;
  /** Answers the release's chart files with this HTTP status until it is called with `undefined`. */
  failFiles(status: number | undefined): void;
}

/**
 * Answers the Registry the player reads in `page`, anything but the fixtures above with 404, and the signed-in
 * Account's subscriptions on the player's own origin: the mock Package's when `subscribed`, else none. With `newest`,
 * the Registry lists the release among its newest; with `offersPackage`, the mock Package among its public ones.
 */
export async function mockRegistry(
  page: Page,
  options: {
    subscribed?: boolean;
    newest?: boolean;
    offersPackage?: boolean;
    levelTwelve?: boolean;
    unsafeFile?: boolean;
    eventAndYear?: boolean;
  } = {},
): Promise<MockRegistry> {
  let subscribed = options.subscribed ?? false;
  let reads = 0;
  let failure: number | undefined;
  let fileFailure: number | undefined;
  const headers = { 'access-control-allow-origin': '*' };
  await page.route(`${REGISTRY}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const file = CHARTS.find(({ sha256 }) => pathname === `/files/${sha256}`);
    if (file !== undefined) {
      reads += 1;
      if (fileFailure !== undefined) return route.fulfill({ status: fileFailure, json: {}, headers });
      return route.fulfill({ body: file.bytes, contentType: 'text/plain', headers });
    }
    if (pathname === MANIFEST_PATH && failure !== undefined) {
      return route.fulfill({ status: failure, json: {}, headers });
    }
    if (pathname === MANIFEST_PATH && options.unsafeFile) {
      return route.fulfill({
        headers,
        json: {
          ...manifest,
          sourceFiles: manifest.sourceFiles.map((file) => ({
            ...file,
            url: 'https://cdn.example.com/chart?access_token=private-fixture',
          })),
        },
      });
    }
    const offers: Record<string, unknown> = {
      ...(options.eventAndYear
        ? {
            '/v0/discover/new': {
              issuer: REGISTRY,
              entries: [catalogEntry],
              publicationYears: { [RELEASE_ID]: 2026 },
              filesModifiedAt: { [RELEASE_ID]: '2008-05-01T12:30:12.000Z' },
            },
            '/v0/discover/packages': { items: [{ ...offeredPackage, event: true }] },
          }
        : {}),
      ...(options.newest === true ? { '/v0/discover/new': { issuer: REGISTRY, entries: [catalogEntry] } } : {}),
      ...(options.offersPackage === true ? { '/v0/discover/packages': { items: [offeredPackage] } } : {}),
    };
    if (options.levelTwelve && pathname === '/v0/catalogs/package/' + PACKAGE_ID) {
      const catalog = catalogOf('package', PACKAGE_ID, PACKAGE_NAME);
      const charts = [
        ...catalogEntry.charts,
        {
          ...catalogEntry.charts[0]!,
          chartId: id(19),
          sourcePath: 'mock/third.bms',
          title: 'Mock Third',
          sha256: hash('sha256', 'third'),
          md5: hash('md5', 'third'),
          chartFingerprint: 'bmfp0:' + hash('sha256', 'third'),
        },
      ];
      return route.fulfill({
        json: { ...catalog, entries: [{ ...catalogEntry, charts: charts.map((chart) => ({ ...chart, level: 12 })) }] },
        headers,
      });
    }
    const answer = offers[pathname] ?? JSON_ANSWERS[pathname];
    return answer === undefined
      ? route.fulfill({ status: 404, json: {}, headers })
      : route.fulfill({ json: answer, headers });
  });
  await page.route('**/api/v0/library/subscriptions', (route) =>
    route.fulfill({
      json: {
        items: subscribed
          ? [
              {
                type: 'package',
                id: PACKAGE_ID,
                name: PACKAGE_NAME,
                catalogURL: `${REGISTRY}/v0/catalogs/package/${PACKAGE_ID}`,
                subscribedAt: UPDATED_AT,
              },
            ]
          : [],
      },
    }),
  );
  await page.route('**/api/v0/library/contains?**', (route) => route.fulfill({ json: { reasons: [] } }));
  return {
    fileReads: () => reads,
    subscribe() {
      subscribed = true;
    },
    failManifest(status) {
      failure = status;
    },
    failFiles(status) {
      fileFailure = status;
    },
  };
}
