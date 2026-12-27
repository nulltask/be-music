import { unzipSync } from 'fflate';

// `fflate` reads a name without the UTF-8 flag as Latin-1 and reports neither its bytes nor the flag, so both are
// recovered here: the bytes from the Latin-1 text, the flag from the central directory.

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP64_END_LOCATOR = 0x07064b50;
const ZIP64_END_OF_CENTRAL_DIRECTORY = 0x06064b50;
const CENTRAL_DIRECTORY_ENTRY = 0x02014b50;
const END_RECORD_SIZE = 22;
/** Bit 11 of an entry's flags: its name is UTF-8. */
const UTF8_NAME_FLAG = 0x0800;

export interface ZIPEntry {
  /** The path as the archive's maker wrote it, whatever encoding the archive holds it in. */
  name: string;
  /** The name `unzipSync` gives the entry, for matching it with other readings of the same archive. */
  rawName: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * Unpacks the entries of a ZIP that `accept` keeps. Every reader of a ZIP someone else made goes through this function,
 * so a Japanese pack's files keep the names its charts use in all of them: an ASCII name and a name flagged as UTF-8
 * stay as they are; any other is UTF-8 when its bytes are, else Shift_JIS, which Japanese archivers write without a
 * flag. A name that is neither keeps the Latin-1 reading.
 */
export function unzipEntries(
  archive: Uint8Array,
  accept: (entry: { name: string; originalSize: number }) => boolean,
): ZIPEntry[] {
  const readName = createEntryNameReader(archive);
  const names = new Map<string, string>();
  const entries = unzipSync(archive, {
    filter: (entry) => {
      const name = readName(entry.name);
      if (!accept({ name, originalSize: entry.originalSize })) return false;
      names.set(entry.name, name);
      return true;
    },
  });
  return Object.entries(entries).map(([rawName, bytes]) => ({ name: names.get(rawName) ?? rawName, rawName, bytes }));
}

/** Reads the names `unzipSync` gives the entries of `archive`, asked for in the directory's order (as its `filter` is). */
function createEntryNameReader(archive: Uint8Array): (name: string) => string {
  let index = -1;
  let flagged: readonly boolean[] | undefined;
  return (name) => {
    index += 1;
    // Only a Latin-1 reading keeps every character within a byte; ASCII reads the same in every encoding.
    if (!/[\u0080-\u00ff]/u.test(name) || /[\u0100-\u{10ffff}]/u.test(name)) return name;
    flagged ??= readUTF8NameFlags(archive);
    if (flagged[index] !== false) return name;
    const bytes = Uint8Array.from(name, (character) => character.charCodeAt(0));
    return decodeStrictly(bytes, 'utf-8') ?? decodeStrictly(bytes, 'shift_jis') ?? name;
  };
}

function decodeStrictly(bytes: Uint8Array, encoding: string): string | undefined {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Whether each entry of the archive's central directory carries the UTF-8 flag, in order; short when it is malformed. */
function readUTF8NameFlags(archive: Uint8Array): boolean[] {
  const flags: boolean[] = [];
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  let end = archive.byteLength - END_RECORD_SIZE;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_CENTRAL_DIRECTORY) end -= 1;
  if (end < 0) return flags;
  let count = view.getUint16(end + 8, true);
  let at = view.getUint32(end + 16, true);
  if (end >= 20 && view.getUint32(end - 20, true) === ZIP64_END_LOCATOR) {
    // The archives read here fit in memory, so the low half of a ZIP64 offset is the whole of it.
    const zip64End = view.getUint32(end - 12, true);
    if (zip64End + 56 <= archive.byteLength && view.getUint32(zip64End, true) === ZIP64_END_OF_CENTRAL_DIRECTORY) {
      count = view.getUint32(zip64End + 32, true);
      at = view.getUint32(zip64End + 48, true);
    }
  }
  for (let entry = 0; entry < count; entry += 1) {
    if (at + 46 > archive.byteLength || view.getUint32(at, true) !== CENTRAL_DIRECTORY_ENTRY) break;
    flags.push((view.getUint16(at + 8, true) & UTF8_NAME_FLAG) !== 0);
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return flags;
}
