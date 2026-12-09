import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import { crc32Update, originalArchiveChunks, originalArchiveSize, type ArchiveEntry } from './original-archive.ts';

const encoder = new TextEncoder();
const files: Record<string, Uint8Array> = {
  'song/a.bms': encoder.encode('#TITLE Song\n#WAV01 kick.wav'),
  'song/kick.wav': encoder.encode('RIFF'.repeat(300)),
  'song/曲名/readme.txt': encoder.encode('日本語のファイル名'),
};

const crcOf = (bytes: Uint8Array) => crc32Update(0, bytes);

async function archiveOf(input: Record<string, Uint8Array>): Promise<Uint8Array> {
  const entries = Object.entries(input).map(([path, bytes]) => ({ path, size: bytes.length, crc32: crcOf(bytes) }));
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

  test('refuses a file whose bytes do not match its size', async () => {
    const entries = [{ path: 'a.bms', size: 10, crc32: 0 }];
    const chunks = originalArchiveChunks(entries, async function* () {
      yield new Uint8Array(4);
    });
    await expect(async () => {
      for await (const _ of chunks) void _;
    }).rejects.toThrow('has 4 bytes, not 10');
  });

  test('refuses files a 32-bit ZIP cannot hold', () => {
    expect(() => originalArchiveSize([{ path: 'a', size: 0xffffffff }])).toThrow(RangeError);
  });
});
