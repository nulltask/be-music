// What the player reads of the Registry's own answers, checked against the types its routes answer by. The two are
// deployed apart and share no types of these, so a field renamed in the Registry fails to compile here, and the reader
// that still looks for the old name fails its test, instead of leaving a folder empty. Catalogs and release manifests
// are not here: both ends check them with `@be-music/registry-schema`.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import type { PageSubject } from '../../../app-registry/src/browse/page-subject.ts';
import type { CourseView } from '../../../app-registry/src/courses/courses.ts';
import type { NewestPage, PackagesPage } from '../../../app-registry/src/discover/discover.ts';
import type { resolveCharts, searchTracks } from '../../../app-registry/src/releases/read.ts';
import type { TableView } from '../../../app-registry/src/tables/tables.ts';
import type { Fetch } from './bemuse-fetch.ts';
import { fetchRegistryCourse, fetchRegistryPage, fetchRegistryTable } from './registry-library.ts';
import { registryChartRowId } from './registry-catalog-charts.ts';
import { readNewestPage, readPackagesPage } from './registry-offer.ts';
import { registryTrackHits } from './registry-search.ts';
import { findRegistryChartRelease } from './replay-link.ts';
import { findTableChartEntries } from './table-charts.ts';

const REGISTRY = 'https://registry.example';
const uuid = (n: number): string => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const AT = '2026-12-07T00:00:00.000Z';
const SHA256 = 'a'.repeat(64);
const MD5 = 'b'.repeat(32);
const FINGERPRINT = `bmfp0:${'1'.repeat(64)}`;
const owner = { id: uuid(9), kind: 'team', slug: 'team', name: 'Team' } as const;

const course: CourseView = {
  id: uuid(1),
  slug: 'course',
  name: 'Course',
  kind: 'nonstop',
  visibility: 'public',
  state: 'published',
  owner,
  currentRevision: {
    id: uuid(2),
    revision: 3,
    courseFingerprint: `bmcourse0:${'2'.repeat(64)}`,
    definition: {
      name: 'Course as published',
      kind: 'nonstop',
      keyMode: 7,
      constraints: ['ln'],
      connections: ['cut'],
      trophies: [{ name: 'gold', missRate: 1, scoreRate: 90 }],
      stages: [{ md5: MD5, sha256: SHA256, title: 'Song', artist: 'Artist', chartFingerprint: FINGERPRINT }],
    },
    publishedAt: AT,
  },
  createdAt: AT,
  updatedAt: AT,
};
const table: TableView = {
  id: uuid(1),
  slug: 'table',
  name: 'Table',
  symbol: '★',
  visibility: 'public',
  state: 'published',
  owner,
  currentRevision: { id: uuid(2), revision: 1, digest: SHA256, entries: 1, publishedAt: AT },
  tableURL: `${REGISTRY}/tables/table/`,
  createdAt: AT,
  updatedAt: AT,
};
const subject: PageSubject = { type: 'package', id: uuid(1), name: 'Package' };
const candidates: Awaited<ReturnType<typeof resolveCharts>> = {
  items: [
    {
      chartId: uuid(1),
      sha256: SHA256,
      md5: MD5,
      chartFingerprint: FINGERPRINT,
      sourcePath: 'song/a.bms',
      title: 'Song',
      artist: 'Artist',
      mode: '7',
      release: {
        id: uuid(2),
        distributionId: uuid(3),
        revision: 1,
        manifestURL: `${REGISTRY}/v0/releases/${uuid(2)}/manifest`,
        publishedAt: AT,
        filesModifiedAt: null,
      },
    },
  ],
};
const tracks: Awaited<ReturnType<typeof searchTracks>> = {
  items: [
    {
      id: uuid(1),
      title: 'Song',
      artist: 'Artist',
      genre: null,
      publisherId: uuid(9),
      distributionId: uuid(3),
      release: {
        id: uuid(2),
        revision: 1,
        manifestURL: `${REGISTRY}/v0/releases/${uuid(2)}/manifest`,
        publishedAt: AT,
      },
    },
  ],
  nextCursor: null,
};
const newest: NewestPage = {
  issuer: REGISTRY,
  entries: [
    {
      releaseId: uuid(2),
      distributionId: uuid(3),
      trackId: uuid(1),
      publisher: { id: uuid(9), name: 'Publisher', kind: 'artist' },
      title: 'Song',
      artist: 'Artist',
      manifestURL: `${REGISTRY}/v0/releases/${uuid(2)}/manifest`,
      manifestDigest: SHA256,
    },
  ],
  publicationYears: { [uuid(2)]: 2026 },
  genres: { [uuid(2)]: 'TRANCE' },
  filesModifiedYears: { [uuid(2)]: 2008 },
  snapshotId: 'f'.repeat(32),
  nextCursor: '1.next',
};
const packages: PackagesPage = {
  items: [
    { id: uuid(1), title: 'Package', owner: { name: 'Owner' }, catalogURL: '/v0/catalogs/package/1', event: true },
  ],
  snapshotId: 'f'.repeat(32),
  nextCursor: '1.next',
};

/** A fetch that answers `route` with `answer`, and nothing else. */
const answering = (route: string, answer: unknown): typeof fetch & Fetch =>
  (async (input: string) =>
    new URL(input).pathname === route.replace('{}', uuid(1))
      ? Response.json(answer)
      : new Response(null, { status: 404 })) as typeof fetch;

/** Every route of the Registry whose answer the player reads field by field, and what it makes of a full answer. */
const READERS: Record<string, (route: string) => Promise<void>> = {
  '/v0/courses/{}': async (route) => {
    const revision = course.currentRevision!;
    const { stages, ...rest } = revision.definition;
    expect(await fetchRegistryCourse(REGISTRY, course.id, answering(route, course))).toEqual({
      ok: true,
      value: {
        courseId: course.id,
        revision: revision.revision,
        courseFingerprint: revision.courseFingerprint,
        name: course.name,
        definition: revision.definition,
        course: {
          ...rest,
          stages: stages.map(({ md5, sha256, title, artist }) => ({ md5, sha256, title, artist })),
          release: true,
          source: { format: 'beatoraja-json' },
        },
      },
    });
  },
  '/v0/tables/{}': async (route) => {
    expect(await fetchRegistryTable(REGISTRY, table.id, answering(route, table))).toEqual({
      ok: true,
      value: { name: '★ Table', tableURL: table.tableURL },
    });
  },
  '/v0/pages/resolve': async (route) => {
    expect(await fetchRegistryPage(REGISTRY, '/packages/package', answering(route, subject))).toEqual({
      ok: true,
      value: { type: 'package', id: subject.id },
    });
  },
  '/v0/charts/resolve': async (route) => {
    const [{ chartId, release }] = candidates.items as [(typeof candidates.items)[0]];
    const fetch = answering(route, candidates);
    expect(await findRegistryChartRelease({ sha256: SHA256 }, REGISTRY, fetch)).toEqual({
      manifestURL: release.manifestURL,
      sha256: SHA256,
    });
    const asked: string[] = [];
    const resolve = async (id: string) => void asked.push(id);
    await findTableChartEntries({ sha256: SHA256 }, REGISTRY, { fetch, resolve: resolve as () => Promise<undefined> });
    expect(asked).toEqual([registryChartRowId(REGISTRY, release.id, chartId)]);
  },
  '/v0/tracks': async () => {
    const [{ id, distributionId, release }] = tracks.items as [(typeof tracks.items)[0]];
    expect(registryTrackHits(tracks)).toEqual([{ trackId: id, distributionId, releaseId: release.id }]);
  },
  '/v0/discover/new': async (route) => {
    expect(await readNewestPage(REGISTRY, undefined, { fetch: answering(route, newest) })).toEqual({
      items: [
        {
          issuer: REGISTRY,
          entry: newest.entries[0],
          publicationYear: 2026,
          productionYear: 2008,
          genre: 'TRANCE',
        },
      ],
      snapshotId: newest.snapshotId,
      nextCursor: newest.nextCursor,
    });
  },
  '/v0/discover/packages': async (route) => {
    expect(await readPackagesPage(REGISTRY, undefined, { fetch: answering(route, packages) })).toEqual({
      items: [
        {
          id: uuid(1),
          title: 'Package',
          owner: 'Owner',
          catalogURL: `${REGISTRY}/v0/catalogs/package/1`,
          event: true,
        },
      ],
      snapshotId: packages.snapshotId,
      nextCursor: packages.nextCursor,
    });
  },
};

/** Documents of `@be-music/registry-schema`, which checks them for both ends. */
const SHARED_DOCUMENTS = ['/v0/catalogs/', '/v0/releases/'];

describe('the Registry’s answers, by the types it answers by', () => {
  test.each(Object.entries(READERS))('reads %s', async (route, read) => {
    await read(route);
  });

  test('covers every route the player asks the Registry for', () => {
    const asked = new Set<string>();
    const sources = `${import.meta.dirname}/..`;
    for (const file of readdirSync(sources, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const code = readFileSync(`${sources}/${file}`, 'utf8').replaceAll(/^\s*(?:\/?\*|\/\/).*$/gm, '');
      for (const [, path] of code.matchAll(/['"`](\/v0\/(?:\$\{[^}]*\}|[^'"`?$])*)/g)) {
        if (!SHARED_DOCUMENTS.some((prefix) => path!.startsWith(prefix))) {
          asked.add(path!.replaceAll(/\$\{[^}]*\}/g, '{}'));
        }
      }
    }
    expect([...asked].sort()).toEqual(Object.keys(READERS).sort());
  });
});
