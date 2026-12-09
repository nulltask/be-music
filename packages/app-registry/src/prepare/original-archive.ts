/**
 * The ZIP of a draft's original files (docs/registry-spec.md section 4.4, `distributions.originalArchive`): every
 * uploaded file under its path, stored as it is. The archive is the same bytes for the same files, so a rerun of the
 * preparation makes the same blob and stores it once.
 *
 * The entries are stored, not compressed: BMS packages are mostly audio and images that do not compress, and a stored
 * entry's size is known before it is read, so the archive's length is known up front and it streams into R2. Each
 * entry's CRC-32 is read first, so the local headers carry it and no data descriptor follows the data: every unzip
 * tool reads the archive, streaming ones included.
 */

/** The media type of the archive. */
export const ORIGINAL_ARCHIVE_MEDIA_TYPE = 'application/zip';

/** One file of the archive: its path in the package (UTF-8, `/`-separated) and its size. */
export interface ArchiveEntry {
  path: string;
  size: number;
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
/** Stored (no compression). */
const METHOD_STORED = 0;
/** Bit 11: the names are UTF-8. */
const FLAG_UTF8 = 0x0800;
/** Version 2.0, the version a stored entry needs. */
const VERSION = 20;
/** 1980-01-01 00:00, the earliest DOS date: every entry gets it, so the archive depends on the files alone. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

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
    size += LOCAL_HEADER_BYTES + name + entry.size + CENTRAL_HEADER_BYTES + name;
  }
  if (size > ZIP32_LIMIT) throw new RangeError('The files are too large for a ZIP archive.');
  return size;
}

function localHeader(entry: ArchiveEntryWithCRC, name: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(LOCAL_HEADER_BYTES + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, FLAG_UTF8, true);
  view.setUint16(8, METHOD_STORED, true);
  view.setUint16(10, DOS_TIME, true);
  view.setUint16(12, DOS_DATE, true);
  view.setUint32(14, entry.crc32, true);
  view.setUint32(18, entry.size, true);
  view.setUint32(22, entry.size, true);
  view.setUint16(26, name.length, true);
  view.setUint16(28, 0, true);
  bytes.set(name, LOCAL_HEADER_BYTES);
  return bytes;
}

function centralHeader(entry: ArchiveEntryWithCRC, name: Uint8Array, offset: number): Uint8Array {
  const bytes = new Uint8Array(CENTRAL_HEADER_BYTES + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, VERSION, true);
  view.setUint16(8, FLAG_UTF8, true);
  view.setUint16(10, METHOD_STORED, true);
  view.setUint16(12, DOS_TIME, true);
  view.setUint16(14, DOS_DATE, true);
  view.setUint32(16, entry.crc32, true);
  view.setUint32(20, entry.size, true);
  view.setUint32(24, entry.size, true);
  view.setUint16(28, name.length, true);
  // Extra field, comment, disk number, internal and external attributes stay zero.
  view.setUint32(42, offset, true);
  bytes.set(name, CENTRAL_HEADER_BYTES);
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

/**
 * The archive's bytes in order: each entry's header and then the pieces `read` yields for it (which must add up to
 * its size), then the central directory. `onEntry` is called before each entry is read.
 */
export async function* originalArchiveChunks(
  entries: readonly ArchiveEntryWithCRC[],
  read: (entry: ArchiveEntryWithCRC) => AsyncIterable<Uint8Array>,
  onEntry: (index: number) => Promise<void> = async () => undefined,
): AsyncGenerator<Uint8Array> {
  originalArchiveSize(entries);
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [index, entry] of entries.entries()) {
    await onEntry(index);
    const name = encoder.encode(entry.path);
    const header = localHeader(entry, name);
    central.push(centralHeader(entry, name, offset));
    yield header;
    let length = 0;
    for await (const piece of read(entry)) {
      length += piece.length;
      yield piece;
    }
    if (length !== entry.size) throw new Error(`The file ${entry.path} has ${length} bytes, not ${entry.size}.`);
    offset += header.length + entry.size;
  }
  const centralSize = central.reduce((total, header) => total + header.length, 0);
  yield* central;
  yield endOfCentralDirectory(entries.length, centralSize, offset);
}
