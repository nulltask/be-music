import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import { zipModifiedTimes } from '../drafts/modified-time.ts';
import {
  crc32Update,
  originalArchiveChunks,
  originalArchiveParts,
  archiveEnd,
  archiveEndSize,
  centralHeaders,
  entriesSize,
  originalArchiveSize,
  type ArchiveEntry,
} from './original-archive.ts';

const encoder = new TextEncoder();
const files: Record<string, Uint8Array> = {
  'song/a.bms': encoder.encode('#TITLE Song\n#WAV01 kick.wav'),
  'song/kick.wav': encoder.encode('RIFF'.repeat(300)),
  'song/曲名/readme.txt': encoder.encode('日本語のファイル名'),
};

const crcOf = (bytes: Uint8Array) => crc32Update(0, bytes);

async function archiveOf(input: Record<string, Uint8Array>, dates: Record<string, string> = {}): Promise<Uint8Array> {
  const entries = Object.entries(input).map(([path, bytes]) => ({
    path,
    size: bytes.length,
    crc32: crcOf(bytes),
    ...(dates[path] === undefined ? {} : { modifiedAt: dates[path] }),
  }));
  const pieces: Uint8Array[] = [];
  for await (const piece of originalArchiveChunks(entries, async function* (entry) {
    const bytes = input[entry.path]!;
    // In two pieces, as a stream would give them.
    yield bytes.subarray(0, 3);
    yield bytes.subarray(3);
  })) {
    pieces.push(piece);
  }
  const archive = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    archive.set(piece, offset);
    offset += piece.length;
  }
  return archive;
}

describe('crc32Update', () => {
  test('gives the CRC-32 ZIP uses, read whole or in pieces', () => {
    const check = encoder.encode('123456789');
    expect(crcOf(check)).toBe(0xcbf43926);
    expect(crc32Update(crc32Update(0, check.subarray(0, 4)), check.subarray(4))).toBe(0xcbf43926);
    expect(crcOf(new Uint8Array())).toBe(0);
  });
});

describe('the original archive', () => {
  test('holds every file under its path, as any unzip tool reads it', async () => {
    const archive = await archiveOf(files);
    expect(unzipSync(archive)).toEqual(files);
  });

  test('is as long as originalArchiveSize says, and the same bytes for the same files', async () => {
    const archive = await archiveOf(files);
    const entries: ArchiveEntry[] = Object.entries(files).map(([path, bytes]) => ({ path, size: bytes.length }));
    expect(archive.length).toBe(originalArchiveSize(entries));
    expect(await archiveOf(files)).toEqual(archive);
  });

  test("dates each entry with its file's time: the local time in the DOS fields, the instant beside it", async () => {
    const dates = { 'song/a.bms': '2008-05-01T21:30:13+09:00', 'song/kick.wav': '2024-12-31T23:59:58-05:00' };
    const archive = await archiveOf(files, dates);
    expect(unzipSync(archive)).toEqual(files);
    const entries: ArchiveEntry[] = Object.entries(files).map(([path, bytes]) => ({
      path,
      size: bytes.length,
      ...(path in dates ? { modifiedAt: dates[path as keyof typeof dates] } : {}),
    }));
    expect(archive.length).toBe(originalArchiveSize(entries));
    // Read on a clock that is neither offset, so only the extended timestamp can give these back.
    expect(Object.fromEntries(zipModifiedTimes(archive, () => 60))).toEqual(dates);
    const view = new DataView(archive.buffer);
    // The first local header's DOS time and date: 21:30:12 (two-second steps) on 2008-05-01.
    expect(view.getUint16(10, true)).toBe((21 << 11) | (30 << 5) | 6);
    expect(view.getUint16(12, true)).toBe((28 << 9) | (5 << 5) | 1);
    expect(await archiveOf(files, dates)).toEqual(archive);
  });

  test('dates an entry without a time 1980-01-01 00:00 with no extra field, as before the Registry kept dates', async () => {
    const archive = await archiveOf({ 'a.bms': encoder.encode('#TITLE A') });
    const view = new DataView(archive.buffer);
    expect([view.getUint16(10, true), view.getUint16(12, true), view.getUint16(28, true)]).toEqual([0, 0x21, 0]);
    expect(zipModifiedTimes(archive).size).toBe(0);
  });

  test('refuses a file whose bytes do not match its size', async () => {
    const entries = [{ path: 'a.bms', size: 10, crc32: 0 }];
    const chunks = originalArchiveChunks(entries, async function* () {
      yield new Uint8Array(4);
    });
    await expect(async () => {
      for await (const _ of chunks) {
        // Drains the stream.
      }
    }).rejects.toThrow('has 4 bytes, not 10');
  });

  test('refuses files a 32-bit ZIP cannot hold', () => {
    expect(() => originalArchiveSize([{ path: 'a', size: 0xffffffff }])).toThrow(RangeError);
  });
});

describe('originalArchiveParts', () => {
  // One dated file, whose headers carry an extra field.
  const dates = { 'song/kick.wav': '2008-05-01T21:30:13+09:00' };
  const entries = Object.entries(files).map(([path, bytes]) => ({
    path,
    size: bytes.length,
    crc32: crcOf(bytes),
    ...(path in dates ? { modifiedAt: dates[path as keyof typeof dates] } : {}),
  }));
  const contents = Object.values(files);
  /** The bytes the parts stand for. */
  const bytesOf = (range?: { offset: number; length: number }) => {
    const pieces = [...originalArchiveParts(entries, range)].map((part) =>
      'bytes' in part ? part.bytes : contents[part.entry]!.subarray(part.offset, part.offset + part.length),
    );
    const joined = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      joined.set(piece, offset);
      offset += piece.length;
    }
    return joined;
  };

  test('lays out the archive originalArchiveChunks writes', async () => {
    expect(bytesOf()).toEqual(await archiveOf(files, dates));
  });

  test('gives any byte range of it, naming only the stretches of the files the range covers', async () => {
    const archive = await archiveOf(files, dates);
    for (let offset = 0; offset < archive.length; offset += 37) {
      for (const length of [1, 29, 30, 31, 500, archive.length]) {
        expect(bytesOf({ offset, length }), `${offset}+${length}`).toEqual(archive.subarray(offset, offset + length));
      }
    }
    // The second file alone: nothing of the first or the third, and no header (with its 9-byte extra field).
    const second = 30 + encoder.encode(entries[0]!.path).length + entries[0]!.size + 30;
    const start = second + encoder.encode(entries[1]!.path).length + 9 + 10;
    expect([...originalArchiveParts(entries, { offset: start, length: 100 })]).toEqual([
      { entry: 1, offset: 10, length: 100 },
    ]);
    expect([...originalArchiveParts(entries, { offset: archive.length, length: 10 })]).toEqual([]);
  });

  test('refuses files a 32-bit ZIP cannot hold', () => {
    expect(() => [...originalArchiveParts([{ path: 'a', size: 0xffffffff, crc32: 0 }])]).toThrow(RangeError);
  });
});

describe('an archive past the limits of a 32-bit ZIP', () => {
  const far = 5 * 1024 ** 3;

  test('gives the offset of an entry past 4 GiB in a ZIP64 extra field', () => {
    const entries = [{ path: 'a.bms', size: 3, crc32: 1 }];
    const bytes = centralHeaders(entries, far);
    expect(bytes.length).toBe(entriesSize(entries, far).central);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(42, true)).toBe(0xffffffff);
    expect(view.getUint16(30, true)).toBe(12);
    expect([view.getUint16(51, true), view.getUint16(53, true)]).toEqual([1, 8]);
    expect(view.getBigUint64(55, true)).toBe(BigInt(far));
    expect(centralHeaders(entries, 0).length).toBe(bytes.length - 12);
  });

  test('ends with the ZIP64 records only where the classic one cannot hold the numbers', () => {
    expect(archiveEnd({ count: 65534, size: 10, offset: 20 }).length).toBe(22);
    for (const directory of [
      { count: 65535, size: 10, offset: 20 },
      { count: 1, size: 10, offset: far },
    ]) {
      const bytes = archiveEnd(directory);
      expect(bytes.length).toBe(archiveEndSize(directory));
      const view = new DataView(bytes.buffer);
      expect([view.getUint32(0, true), view.getUint32(56, true), view.getUint32(76, true)]).toEqual([
        0x06064b50, 0x07064b50, 0x06054b50,
      ]);
      expect(view.getBigUint64(32, true)).toBe(BigInt(directory.count));
      expect(view.getBigUint64(48, true)).toBe(BigInt(directory.offset));
      // The locator points at the record, which follows the central directory.
      expect(view.getBigUint64(64, true)).toBe(BigInt(directory.offset + directory.size));
      expect(view.getUint16(76 + 10, true)).toBe(Math.min(directory.count, 0xffff));
      expect(view.getUint32(76 + 16, true)).toBe(Math.min(directory.offset, 0xffffffff));
    }
  });
});
