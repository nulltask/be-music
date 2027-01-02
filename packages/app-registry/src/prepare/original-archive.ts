/**
 * The ZIP of a draft's original files (docs/registry-spec.md section 4.4, `distributions.originalArchive`): every
 * uploaded file under its path, stored as it is. The archive is the same bytes for the same files, so a rerun of the
 * preparation describes the same archive.
 *
 * The entries are stored, not compressed: BMS files are mostly audio and images that do not compress, and a stored
 * entry's size is known before it is read, so the archive's length and the place of every byte in it are known from
 * the files' paths, sizes and CRC-32s alone. The Registry therefore keeps that list and not the archive, and makes
 * the archive, or any byte range of it, from the files' blobs when it is downloaded (`originalArchiveParts`). Each
 * entry's CRC-32 is in its local header, so no data descriptor follows the data: every unzip tool reads the archive,
 * streaming ones included.
 *
 * Each entry carries its file's date where the upload recorded one (`ModifiedAt`): the local time in the DOS fields
 * and the instant in an extended timestamp extra field, so the same files with the same dates make the same bytes. An
 * entry without a date gets 1980-01-01 00:00, the earliest DOS date, and no extra field, as every entry did before
 * the Registry kept dates, so the archives indexed then keep their bytes.
 */

import { dosDateTimeOf, EXTENDED_TIMESTAMP_ID, extendedTimestampOf, parseModifiedAt } from '../drafts/modified-time.ts';

/** The media type of the archive. */
export const ORIGINAL_ARCHIVE_MEDIA_TYPE = 'application/zip';

/** One file of the archive: its path in the BMS (UTF-8, `/`-separated), its size and when it last changed. */
export interface ArchiveEntry {
  path: string;
  size: number;
  /** The file's `ModifiedAt` time; the archive dates the entry 1980-01-01 00:00 without it. */
  modifiedAt?: string;
}

/** An entry with the CRC-32 of its bytes. */
export interface ArchiveEntryWithCRC extends ArchiveEntry {
  crc32: number;
}

/** Bytes a 32-bit ZIP can address; the upload limits keep a draft well under it. */
const ZIP32_LIMIT = 0xffffffff;
/** Entries a 32-bit ZIP can count. */
const ZIP32_ENTRY_LIMIT = 0xffff;

const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_OF_CENTRAL_DIRECTORY_BYTES = 22;
/** The ZIP64 end of central directory record and its locator, which stand before the classic end record. */
const ZIP64_END_BYTES = 56 + 20;
/** The ZIP64 extra field of a central header whose entry starts past a 32-bit offset: the offset alone. */
const ZIP64_OFFSET_EXTRA_BYTES = 12;
/** Stored (no compression). */
const METHOD_STORED = 0;
/** Bit 11: the names are UTF-8. */
const FLAG_UTF8 = 0x0800;
/** Version 2.0, the version a stored entry needs. */
const VERSION = 20;
/** Version 4.5, the version ZIP64 needs. */
const VERSION_ZIP64 = 45;
/** 1980-01-01 00:00, the earliest DOS date: the date of an entry whose file has none. */
const UNDATED = { date: (0 << 9) | (1 << 5) | 1, time: 0 };

/** The DOS date and time of an entry and its extra field, empty for an undated entry. */
function datingOf(entry: ArchiveEntry): { date: number; time: number; extra: Uint8Array } {
  const time = entry.modifiedAt === undefined ? undefined : parseModifiedAt(entry.modifiedAt);
  if (time === undefined) return { ...UNDATED, extra: new Uint8Array(0) };
  const stamp = extendedTimestampOf(time.instant);
  const extra = new Uint8Array(stamp === undefined ? 0 : 4 + stamp.length);
  if (stamp !== undefined) {
    const view = new DataView(extra.buffer);
    view.setUint16(0, EXTENDED_TIMESTAMP_ID, true);
    view.setUint16(2, stamp.length, true);
    extra.set(stamp, 4);
  }
  return { ...dosDateTimeOf(time.wall), extra };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (ISO-HDLC, as ZIP uses it) of bytes read in pieces: start at 0 and pass each piece with the last value. */
export function crc32Update(crc: number, bytes: Uint8Array): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

const encoder = new TextEncoder();

/** The total length of the archive of `entries`; throws when it does not fit a 32-bit ZIP. */
export function originalArchiveSize(entries: readonly ArchiveEntry[]): number {
  if (entries.length > ZIP32_ENTRY_LIMIT) throw new RangeError('Too many files for a ZIP archive.');
  let size = END_OF_CENTRAL_DIRECTORY_BYTES;
  for (const entry of entries) {
    const name = encoder.encode(entry.path).length;
    const extra = datingOf(entry).extra.length;
    size += LOCAL_HEADER_BYTES + name + extra + entry.size + CENTRAL_HEADER_BYTES + name + extra;
  }
  if (size > ZIP32_LIMIT) throw new RangeError('The files are too large for a ZIP archive.');
  return size;
}

function localHeader(entry: ArchiveEntryWithCRC, name: Uint8Array): Uint8Array {
  const dating = datingOf(entry);
  const bytes = new Uint8Array(LOCAL_HEADER_BYTES + name.length + dating.extra.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, FLAG_UTF8, true);
  view.setUint16(8, METHOD_STORED, true);
  view.setUint16(10, dating.time, true);
  view.setUint16(12, dating.date, true);
  view.setUint32(14, entry.crc32, true);
  view.setUint32(18, entry.size, true);
  view.setUint32(22, entry.size, true);
  view.setUint16(26, name.length, true);
  view.setUint16(28, dating.extra.length, true);
  bytes.set(name, LOCAL_HEADER_BYTES);
  bytes.set(dating.extra, LOCAL_HEADER_BYTES + name.length);
  return bytes;
}

/** The central header of an entry whose local header is at `offset`, in a ZIP64 extra field when 32 bits cannot hold it. */
function centralHeader(entry: ArchiveEntryWithCRC, name: Uint8Array, offset: number): Uint8Array {
  const dating = datingOf(entry);
  const zip64 = offset >= ZIP32_LIMIT;
  const extraBytes = dating.extra.length + (zip64 ? ZIP64_OFFSET_EXTRA_BYTES : 0);
  const bytes = new Uint8Array(CENTRAL_HEADER_BYTES + name.length + extraBytes);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, zip64 ? VERSION_ZIP64 : VERSION, true);
  view.setUint16(6, zip64 ? VERSION_ZIP64 : VERSION, true);
  view.setUint16(8, FLAG_UTF8, true);
  view.setUint16(10, METHOD_STORED, true);
  view.setUint16(12, dating.time, true);
  view.setUint16(14, dating.date, true);
  view.setUint32(16, entry.crc32, true);
  view.setUint32(20, entry.size, true);
  view.setUint32(24, entry.size, true);
  view.setUint16(28, name.length, true);
  view.setUint16(30, extraBytes, true);
  // Comment, disk number, internal and external attributes stay zero.
  view.setUint32(42, zip64 ? 0xffffffff : offset, true);
  bytes.set(name, CENTRAL_HEADER_BYTES);
  bytes.set(dating.extra, CENTRAL_HEADER_BYTES + name.length);
  if (zip64) {
    const extra = CENTRAL_HEADER_BYTES + name.length + dating.extra.length;
    view.setUint16(extra, 1, true);
    view.setUint16(extra + 2, 8, true);
    view.setBigUint64(extra + 4, BigInt(offset), true);
  }
  return bytes;
}

function endOfCentralDirectory(count: number, size: number, offset: number): Uint8Array {
  const bytes = new Uint8Array(END_OF_CENTRAL_DIRECTORY_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return bytes;
}

/** Where the central directory of an archive is and how many entries it lists. */
export interface CentralDirectory {
  count: number;
  size: number;
  offset: number;
}

const needsZIP64 = ({ count, size, offset }: CentralDirectory) =>
  count >= ZIP32_ENTRY_LIMIT || size >= ZIP32_LIMIT || offset >= ZIP32_LIMIT;

/** How long {@link archiveEnd} is. */
export const archiveEndSize = (directory: CentralDirectory): number =>
  END_OF_CENTRAL_DIRECTORY_BYTES + (needsZIP64(directory) ? ZIP64_END_BYTES : 0);

/** What follows the central directory of an archive of any size: the end record, after ZIP64's where it needs them. */
export function archiveEnd(directory: CentralDirectory): Uint8Array {
  const { count, size, offset } = directory;
  if (!needsZIP64(directory)) return endOfCentralDirectory(count, size, offset);
  const bytes = new Uint8Array(archiveEndSize(directory));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x06064b50, true);
  // The size of this record after this field.
  view.setBigUint64(4, 44n, true);
  view.setUint16(12, VERSION_ZIP64, true);
  view.setUint16(14, VERSION_ZIP64, true);
  view.setBigUint64(24, BigInt(count), true);
  view.setBigUint64(32, BigInt(count), true);
  view.setBigUint64(40, BigInt(size), true);
  view.setBigUint64(48, BigInt(offset), true);
  // The locator: where the record above starts, and that the archive is one disk.
  view.setUint32(56, 0x07064b50, true);
  view.setBigUint64(64, BigInt(offset + size), true);
  view.setUint32(72, 1, true);
  const classic = endOfCentralDirectory(
    Math.min(count, ZIP32_ENTRY_LIMIT),
    Math.min(size, ZIP32_LIMIT),
    Math.min(offset, ZIP32_LIMIT),
  );
  bytes.set(classic, ZIP64_END_BYTES);
  return bytes;
}

/** How long the local headers and files of `entries` are, and their central headers, from `offset` in an archive. */
export function entriesSize(entries: readonly ArchiveEntry[], offset: number): { local: number; central: number } {
  let local = 0;
  let central = 0;
  for (const entry of entries) {
    const named = encoder.encode(entry.path).length + datingOf(entry).extra.length;
    central += CENTRAL_HEADER_BYTES + named + (offset + local >= ZIP32_LIMIT ? ZIP64_OFFSET_EXTRA_BYTES : 0);
    local += LOCAL_HEADER_BYTES + named + entry.size;
  }
  return { local, central };
}

/** The central headers of `entries`, whose local headers start at `offset` in the archive, as one piece. */
export function centralHeaders(entries: readonly ArchiveEntryWithCRC[], offset: number): Uint8Array {
  const bytes = new Uint8Array(entriesSize(entries, offset).central);
  let at = 0;
  let start = offset;
  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const header = centralHeader(entry, name, start);
    bytes.set(header, at);
    at += header.length;
    start += LOCAL_HEADER_BYTES + name.length + datingOf(entry).extra.length + entry.size;
  }
  return bytes;
}

/** The pieces of the local headers and files of `entries` between the bytes `from` and `to`, counted from the first. */
export function* localParts(entries: readonly ArchiveEntryWithCRC[], from: number, to: number): Generator<ArchivePart> {
  let offset = 0;
  for (const [index, entry] of entries.entries()) {
    if (offset >= to) return;
    const header = localHeader(entry, encoder.encode(entry.path));
    const headerPart = header.subarray(Math.max(0, from - offset), Math.max(0, to - offset));
    if (headerPart.length > 0) yield { bytes: headerPart };
    offset += header.length;
    const start = Math.max(from, offset);
    const end = Math.min(to, offset + entry.size);
    if (start < end) yield { entry: index, offset: start - offset, length: end - start };
    offset += entry.size;
  }
}

/**
 * The archive's bytes in order: each entry's header and then the pieces `read` yields for it (which must add up to
 * its size), then the central directory. `onEntry` is called before each entry is read.
 */
export async function* originalArchiveChunks(
  entries: readonly ArchiveEntryWithCRC[],
  read: (entry: ArchiveEntryWithCRC) => AsyncIterable<Uint8Array>,
  onEntry: (index: number) => Promise<void> = async () => undefined,
): AsyncGenerator<Uint8Array> {
  for (const part of originalArchiveParts(entries)) {
    if ('bytes' in part) {
      yield part.bytes;
      continue;
    }
    await onEntry(part.entry);
    const entry = entries[part.entry]!;
    let length = 0;
    for await (const piece of read(entry)) {
      length += piece.length;
      yield piece;
    }
    if (length !== entry.size) throw new Error(`The file ${entry.path} has ${length} bytes, not ${entry.size}.`);
  }
}

/** A piece of an archive: bytes made here (headers), or a stretch of an entry's file. */
export type ArchivePart = { bytes: Uint8Array } | { entry: number; offset: number; length: number };

/**
 * The pieces of the archive of `entries` that `range` covers, in order; the whole archive without a range. The
 * archive's layout follows from the entries alone, so any byte range of it is made without the bytes before it: a
 * download resumes, and nothing but the files themselves needs to be stored.
 */
export function* originalArchiveParts(
  entries: readonly ArchiveEntryWithCRC[],
  range?: { offset: number; length: number },
): Generator<ArchivePart> {
  const total = originalArchiveSize(entries);
  const from = range?.offset ?? 0;
  const to = range === undefined ? total : Math.min(total, range.offset + range.length);
  /** The part of `bytes`, which starts at `at`, inside the range. */
  const cut = (bytes: Uint8Array, at: number): ArchivePart | undefined => {
    const start = Math.max(from, at);
    const end = Math.min(to, at + bytes.length);
    return start < end ? { bytes: bytes.subarray(start - at, end - at) } : undefined;
  };
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [index, entry] of entries.entries()) {
    const name = encoder.encode(entry.path);
    central.push(centralHeader(entry, name, offset));
    const headerBytes = LOCAL_HEADER_BYTES + name.length + datingOf(entry).extra.length;
    if (offset < to && offset + headerBytes > from) {
      const part = cut(localHeader(entry, name), offset);
      if (part !== undefined) yield part;
    }
    offset += headerBytes;
    const start = Math.max(from, offset);
    const end = Math.min(to, offset + entry.size);
    if (range === undefined || start < end) yield { entry: index, offset: start - offset, length: end - start };
    offset += entry.size;
  }
  const centralSize = central.reduce((sum, header) => sum + header.length, 0);
  const centralOffset = offset;
  for (const header of central) {
    const part = cut(header, offset);
    if (part !== undefined) yield part;
    offset += header.length;
  }
  const end = cut(endOfCentralDirectory(entries.length, centralSize, centralOffset), offset);
  if (end !== undefined) yield end;
}
