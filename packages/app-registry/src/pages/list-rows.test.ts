import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import type { CourseView } from '../courses/courses.ts';
import type { PackageView } from '../packages/packages.ts';
import type { TableView } from '../tables/tables.ts';
import { artistRow, chartSummaryDetails, courseRow, packageRow, tableRow } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { myCourseRow } from './course-pages.ts';
import { draftRow } from './draft-pages.ts';
import { myPackageRow } from './package-pages.ts';
import { myTableRow } from './table-pages.ts';

const owner = { id: 'p-1', kind: 'artist', slug: 'ann', name: 'Ann' } as const;
const at = '2026-10-13T20:00:00.000Z';

const pkg: PackageView & { downloads: []; addURL: string; tracks: number } = {
  id: 'k-1',
  slug: 'mix',
  title: 'Mix',
  description: '',
  visibility: 'unlisted',
  state: 'published',
  owner,
  currentEdition: { id: 'e-1', revision: 2, digest: 'd', publishedAt: at },
  catalogURL: null,
  bemuseURL: null,
  createdAt: at,
  updatedAt: at,
  downloads: [],
  addURL: 'https://play.example/add',
  tracks: 3,
};

const table: TableView = {
  id: 't-1',
  slug: 'insane',
  name: 'Insane',
  symbol: '★',
  visibility: 'public',
  state: 'draft',
  owner,
  currentRevision: { id: 'r-1', revision: 1, digest: 'd', entries: 5, publishedAt: at },
  tableURL: null,
  createdAt: at,
  updatedAt: at,
};

const course = {
  id: 'c-1',
  slug: 'dan',
  name: 'Dan',
  kind: 'dan',
  visibility: 'private',
  state: 'yanked',
  owner,
  currentRevision: null,
  createdAt: at,
  updatedAt: at,
} as unknown as CourseView;

const dates = (row: string) => row.match(/precision="recent"/g)?.length ?? 0;

describe('public list rows', () => {
  test('creator rows distinguish teams and count all members beyond the visible avatars', () => {
    const members = Array.from({ length: 7 }, (_, i) => ({ ...owner, slug: 'artist-' + i }));
    const team = { ...owner, kind: 'team' as const, tracks: 1, members };
    const ja = renderHTML(artistRow('ja', team));
    expect(ja).toContain('チーム');
    expect(ja).toContain('7人');
    expect(ja).toContain('1曲');
    expect(ja.match(/role="listitem"/g)).toHaveLength(5);
    const en = renderHTML(artistRow('en', team));
    expect(en).toContain('7 members');
    expect(en).toContain('1 track');
    const solo = renderHTML(artistRow('en', { ...owner, tracks: 2 }));
    expect(solo).toContain('inline-size:40px');
    expect(solo).not.toContain('data-team-members');
    expect(solo).not.toContain('>Team<');
  });
  test('a Package shows its owner, track count and publication or update date', () => {
    const row = renderHTML(packageRow('en', pkg));
    expect(row).toContain('href="/artists/ann"');
    expect(row).toContain('3 tracks');
    expect(row).toContain('Updated');
    expect(row).not.toContain('Edition 2');
    const first = { ...pkg, tracks: 1, currentEdition: { ...pkg.currentEdition!, revision: 1 } };
    expect(renderHTML(packageRow('en', first))).toContain('Published');
    expect(renderHTML(packageRow('ja', first))).toContain('公開');
    expect(renderHTML(packageRow('ja', pkg))).toContain('更新');
    expect(renderHTML(packageRow('ja', pkg))).toContain('3曲');
    expect(dates(row)).toBe(1);
  });

  test('package actions add the collection or download a single track', () => {
    const item = { ...pkg, downloads: [{ label: 'Orbit', size: '2 KiB', href: '/orbit.zip' }] };
    const row = renderHTML(packageRow('en', item));
    expect(row).toContain('Add all tracks to your library');
    expect(row).toContain('Choose a track to download');
    expect(row).toContain('Orbit');
    expect(row).toContain('ZIP · 2 KiB');
    expect(renderHTML(packageRow('ja', item))).toContain('ダウンロードする楽曲を選択');
    expect(renderHTML(packageRow('ja', pkg))).not.toContain('data-download-menu');
  });

  test('a Package of several downloadable tracks offers them all at once', () => {
    const row = (tracks: number) =>
      renderHTML(
        packageRow('ja', {
          ...pkg,
          downloads: [{ label: 'Orbit', size: '2 KiB', href: '/orbit.zip' }],
          collected: { tracks, original: { url: '/all.zip', size: 4096 } },
        }),
      );
    expect(row(2)).toContain('href="/all.zip"');
    expect(row(2)).toContain('2曲をまとめてダウンロード');
    expect(row(1)).not.toContain('/all.zip');
  });

  test('a row on its owner’s page leaves the owner out', () => {
    expect(renderHTML(packageRow('en', pkg, undefined, owner.id))).not.toContain('href="/artists/ann"');
    expect(renderHTML(tableRow('en', table, undefined, owner.id))).not.toContain('href="/artists/ann"');
    expect(renderHTML(courseRow('en', { ...course, addURL: '', playURL: '' }, undefined, owner.id))).not.toContain(
      'href="/artists/ann"',
    );
  });

  test('a difficulty table shows when its revision was published', () => {
    expect(dates(renderHTML(tableRow('en', table)))).toBe(1);
  });

  test('an Artist with no listed track does not say 0 tracks', () => {
    expect(renderHTML(artistRow('en', { ...owner, tracks: 0 }))).not.toContain('0 tracks');
    expect(renderHTML(artistRow('en', { ...owner, tracks: 2 }))).toContain('2 tracks');
  });
});

describe('Studio list rows', () => {
  test('a published Package shows its size, revision and last change, and who can reach it', () => {
    const row = renderHTML(myPackageRow('en', pkg, undefined));
    expect(row).toContain('3 tracks');
    expect(row).toContain('Revision 2');
    expect(row).toMatch(/Updated <\/span\s*><be-music-local-time/);
    expect(row).toMatch(/lucide-link[^]*Unlisted/);
    expect(row).not.toContain('Published');
    expect(dates(row)).toBe(1);
    const ja = renderHTML(myPackageRow('ja', pkg, undefined));
    expect(ja).toContain('3曲');
    expect(ja).toMatch(/<\/be-music-local-time\s*> 更新/);
    expect(ja).toContain('限定公開');
  });

  test('a Package that is not published shows its state in place of who can reach it', () => {
    const draft = renderHTML(myPackageRow('ja', { ...pkg, state: 'draft', currentEdition: null }, undefined));
    expect(draft).toMatch(/class="badge"[^>]*>下書き</);
    expect(draft).not.toContain('限定公開');
    expect(draft).not.toContain('リビジョン');
    // A taken-down Package keeps no revision to speak of, even while one is on record.
    const down = renderHTML(myPackageRow('en', { ...pkg, state: 'yanked' }, undefined));
    expect(down).toMatch(/class="badge"[^>]*>Taken down</);
    expect(down).not.toContain('Revision');
  });

  test('a draft or taken-down work keeps its badge', () => {
    expect(renderHTML(myTableRow('en', table, undefined))).toMatch(/class="badge"[^>]*>Draft</);
    expect(renderHTML(myCourseRow('en', course, undefined))).toMatch(/class="badge"[^>]*>Taken down</);
    expect(renderHTML(myCourseRow('en', course, undefined))).toContain('Private');
  });

  test('the current Publisher’s own lists leave the owner out', () => {
    expect(renderHTML(myPackageRow('en', pkg, undefined))).toContain('Ann');
    expect(renderHTML(myPackageRow('en', pkg, undefined, owner.id))).not.toContain('Ann');
    const draft = {
      id: 'd-1',
      publisher: { id: owner.id, kind: 'artist', slug: 'ann', displayName: 'Ann' },
      state: 'READY',
      generation: 1,
      title: 'Song',
      updatedAt: at,
    } as const;
    expect(renderHTML(draftRow('en', draft, undefined))).toContain('Ann');
    expect(renderHTML(draftRow('en', draft, undefined, undefined, owner.id))).not.toContain('Ann');
  });
});

describe('a track’s chart summary', () => {
  const t = browseText('en');
  test('names the key modes and the level span', () => {
    expect(chartSummaryDetails(t, { modes: ['7', '14'], level: { min: 3, max: 12 } })).toEqual([
      '7KEY / 14KEY',
      'Level 3–12',
    ]);
    expect(chartSummaryDetails(t, { modes: ['9-pms'], level: { min: 5, max: 5 } })).toEqual(['9KEY', 'Level 5']);
    expect(browseText('ja').level).toBe('レベル');
  });

  test('says nothing a track’s charts do not give', () => {
    expect(chartSummaryDetails(t, { modes: [], level: null })).toEqual([null, null]);
    expect(chartSummaryDetails(t, undefined)).toEqual([]);
  });
});
