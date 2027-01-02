/**
 * The ZIP of all the tracks of a Package (docs/registry-spec.md section 4.4): the files of each track's own ZIP in a
 * folder named after the track. Nothing is stored for it. Its layout follows from the indexes of the tracks' ZIPs, so
 * any byte range is made from them and the files' blobs, as a track's ZIP is.
 *
 * A Package may hold a thousand tracks of a thousand files each, more than a Worker can keep in memory. So the indexes
 * are read one after another, once to measure the ZIP and again as their part of it is sent, and only each track's
 * measures stay. The ZIP takes the ZIP64 records once it outgrows 4 GiB or 65,534 files.
 */

import { sha256HexAsync } from '@be-music/shared-utils/hash';
import type { Cell, Row } from '../db/rows.ts';
import { R2_CONCURRENCY } from '../jobs/runner.ts';
import {
  archivePartChunks,
  fixedLengthStream,
  readArchiveIndex,
  type ArchiveIndexEntry,
} from '../prepare/archive-run.ts';
import { archiveEnd, archiveEndSize, centralHeaders, entriesSize, localParts } from '../prepare/original-archive.ts';
import { ARCHIVE_ALLOWED } from '../releases/archive-rights.ts';
import { blobKey } from '../storage/blob-key.ts';
import { entryAllowed } from './rules.ts';

/** The ZIPs a Package offers: the original files, or the compact version of each track that has one. */
export const PACKAGE_ARCHIVE_FORMATS = ['original', 'compact'] as const;
export type PackageArchiveFormat = (typeof PACKAGE_ARCHIVE_FORMATS)[number];

/** A track's ZIP as a Package's takes it in: the folder its files go to and the SHA-256 that names its index. */
export interface PackageArchiveSource {
  folder: string;
  sha256: string;
}

/** The ZIPs of a track of a Package. */
export interface PackageTrackArchives {
  title: string;
  artist: string;
  original: { sha256: string; size: number };
  compact?: { sha256: string; size: number };
}

/**
 * The tracks of each of `packageIds` whose files anyone may download now, in the order of its latest Edition: those the
 * Package may list (section 3.4) and whose rights allow it. A ZIP stored before the Registry kept indexes is left out
 * until it is migrated.
 */
export async function packageTrackArchives(
  db: D1Database,
  packageIds: readonly string[],
): Promise<Map<string, PackageTrackArchives[]>> {
  const found = new Map<string, PackageTrackArchives[]>();
  if (packageIds.length === 0) return found;
  const allowed = entryAllowed({
    release: 'r',
    packageId: 'c.id',
    visibility: 'c.visibility',
    ownerPublisherId: 'c.owner_publisher_id',
  });
  const rows = await db
    .prepare(
      `select c.id as package_id, e.position, t.title, t.artist, b.role, b.sha256, blobs.size
       from packages c join publishers p on p.id = c.owner_publisher_id
         join package_entries e on e.edition_id = c.current_edition_id
         join releases r on r.id = e.release_id join distributions d on d.id = r.distribution_id
         join tracks t on t.id = d.track_id
         join release_blobs b on b.release_id = r.id join blobs on blobs.sha256 = b.sha256
       where c.id in (select value from json_each(?)) and c.state = 'published' and c.visibility <> 'private'
         and p.status = 'active' and b.role in ('original-archive', 'compact-archive')
         and blobs.r2_key like 'archives/%' and ${ARCHIVE_ALLOWED} and ${allowed}
       order by c.id, e.position, b.role desc`,
    )
    .bind(JSON.stringify(packageIds))
    .all<
      Row<'tracks', 'title' | 'artist'> &
        Row<'release_blobs', 'role' | 'sha256'> &
        Row<'blobs', 'size'> &
        Row<'package_entries', 'position'> & { package_id: Cell<'packages', 'id'> }
    >();
  let last: { key: string; track: PackageTrackArchives } | undefined;
  for (const { package_id, position, title, artist, role, sha256, size } of rows.results) {
    const key = `${package_id} ${position}`;
    // The original sorts first. Whoever may download the compact version may download the originals too.
    if (role === 'original-archive') {
      const track = { title, artist, original: { sha256, size } };
      const tracks = found.get(package_id) ?? [];
      tracks.push(track);
      found.set(package_id, tracks);
      last = { key, track };
    } else if (last?.key === key) last.track.compact = { sha256, size };
  }
  return found;
}

/** The most UTF-8 bytes of a folder's name: file systems hold 255, and a number may follow. */
const FOLDER_BYTES = 200;

/**
 * The folder of each track, `[artist] title` as BMS folders are named: without the characters Windows refuses, and
 * numbered where another track has the same name in any case.
 */
export function packageFolders(tracks: readonly { title: string; artist: string }[]): string[] {
  const taken = new Set<string>();
  return tracks.map(({ title, artist }) => {
    const wanted = (artist.trim() === '' ? title : `[${artist.trim()}] ${title}`).normalize('NFC');
    let name = '';
    let bytes = 0;
    for (const char of wanted) {
      const safe = /[\p{Cc}\p{Cs}\\/:*?"<>|]/u.test(char) ? '_' : char;
      bytes += new TextEncoder().encode(safe).length;
      if (bytes > FOLDER_BYTES) break;
      name += safe;
    }
    // Windows drops trailing dots and spaces, and takes names such as `CON` or `nul.txt` for devices.
    name = name.trim().replace(/[. ]+$/, '') || 'track';
    if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)) name = `_${name}`;
    let folder = name;
    for (let n = 2; taken.has(folder.toLowerCase()); n += 1) folder = `${name} (${n})`;
    taken.add(folder.toLowerCase());
    return folder;
  });
}

/** What a Package's ZIP is made of, or null when anyone may not read the Package or download any of its tracks. */
export async function loadPackageArchive(
  db: D1Database,
  packageId: string,
  format: PackageArchiveFormat,
): Promise<{ title: string; sources: PackageArchiveSource[] } | null> {
  const tracks = (await packageTrackArchives(db, [packageId])).get(packageId);
  if (tracks === undefined) return null;
  const pkg = await db
    .prepare('select title from packages where id = ?')
    .bind(packageId)
    .first<Row<'packages', 'title'>>();
  if (pkg === null) return null;
  const folders = packageFolders(tracks);
  return {
    title: pkg.title,
    sources: tracks.map((track, index) => ({
      folder: folders[index]!,
      sha256: ((format === 'compact' ? track.compact : undefined) ?? track.original).sha256,
    })),
  };
}

/** Names the bytes of a Package's ZIP, which follow from its sources: its ETag, so a changed Package is not resumed. */
export const packageArchiveDigest = (sources: readonly PackageArchiveSource[]): Promise<string> =>
  sha256HexAsync(new TextEncoder().encode(JSON.stringify(sources.map(({ folder, sha256 }) => [folder, sha256]))));

/** The files of a track's ZIP in its folder of the Package's, which takes the place of a folder that holds them all. */
export function packageEntries(folder: string, entries: readonly ArchiveIndexEntry[]): ArchiveIndexEntry[] {
  const first = entries[0]?.path ?? '';
  const root = first.slice(0, first.indexOf('/') + 1);
  const shared = root !== '' && entries.every((entry) => entry.path.startsWith(root)) ? root.length : 0;
  return entries.map((entry) => ({ ...entry, path: `${folder}/${entry.path.slice(shared)}` }));
}

async function sourceEntries(bucket: R2Bucket, source: PackageArchiveSource): Promise<ArchiveIndexEntry[]> {
  const index = await readArchiveIndex(bucket, source.sha256);
  if (index === null) throw new Error(`The index of the ZIP ${source.sha256} is missing.`);
  return packageEntries(source.folder, index.entries);
}

/** Where a track's files and their central headers are in a Package's ZIP. */
interface SourceLayout {
  source: PackageArchiveSource;
  offset: number;
  local: number;
  central: number;
}

export interface PackageArchiveLayout {
  sources: SourceLayout[];
  count: number;
  /** Where the central directory starts and how long it is. */
  centralOffset: number;
  centralSize: number;
  size: number;
}

/** Measures the ZIP of `sources` from their indexes, `R2_CONCURRENCY` of which are in memory at most. */
export async function packageArchiveLayout(
  bucket: R2Bucket,
  sources: readonly PackageArchiveSource[],
): Promise<PackageArchiveLayout> {
  const layouts: SourceLayout[] = [];
  let count = 0;
  let centralOffset = 0;
  let centralSize = 0;
  for (let at = 0; at < sources.length; at += R2_CONCURRENCY) {
    const group = sources.slice(at, at + R2_CONCURRENCY);
    const loaded = await Promise.all(group.map((source) => sourceEntries(bucket, source)));
    for (const [index, entries] of loaded.entries()) {
      const { local, central } = entriesSize(entries, centralOffset);
      layouts.push({ source: group[index]!, offset: centralOffset, local, central });
      count += entries.length;
      centralOffset += local;
      centralSize += central;
    }
  }
  const end = archiveEndSize({ count, size: centralSize, offset: centralOffset });
  return { sources: layouts, count, centralOffset, centralSize, size: centralOffset + centralSize + end };
}

/** The bytes of a Package's ZIP, or of one byte range of it, read as the stream is. */
export function packageArchiveStream(
  bucket: R2Bucket,
  layout: PackageArchiveLayout,
  range: { offset: number; length: number } = { offset: 0, length: layout.size },
): ReadableStream<Uint8Array> {
  const from = range.offset;
  const to = Math.min(layout.size, range.offset + range.length);
  const chunks = async function* (): AsyncGenerator<Uint8Array> {
    for (const { source, offset, local } of layout.sources) {
      if (offset + local <= from || offset >= to) continue;
      const entries = await sourceEntries(bucket, source);
      const parts = [...localParts(entries, Math.max(0, from - offset), Math.min(local, to - offset))];
      yield* archivePartChunks(bucket, blobKey, entries, parts);
    }
    /** The part of `bytes`, which starts at `at`, inside the range. */
    const cut = (bytes: Uint8Array, at: number) => bytes.subarray(Math.max(0, from - at), Math.max(0, to - at));
    let at = layout.centralOffset;
    for (const { source, offset, central } of layout.sources) {
      if (at + central > from && at < to) yield cut(centralHeaders(await sourceEntries(bucket, source), offset), at);
      at += central;
    }
    const end = archiveEnd({ count: layout.count, size: layout.centralSize, offset: layout.centralOffset });
    if (at < to) yield cut(end, at);
  };
  return fixedLengthStream(chunks(), Math.max(0, to - from));
}
