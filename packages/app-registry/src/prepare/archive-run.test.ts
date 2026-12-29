import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import { archiveIndexKey } from '../storage/blob-key.ts';
import {
  ARCHIVE_READ_AHEAD_FILE_BYTES,
  archiveSizeOf,
  archiveStream,
  buildOriginalArchive,
  crc32OfStream,
  readArchiveIndex,
} from './archive-run.ts';
import { crc32Update } from './original-archive.ts';

const encoder = new TextEncoder();

/**
 * A bucket of blobs keyed by SHA-256 that counts its reads and how many are in flight at once, and keeps what is put
 * into it.
 */
function fakeBucket(blobs: Map<string, Uint8Array>) {
  const stats = { gets: new Map<string, number>(), inFlight: 0, maxInFlight: 0, puts: 0 };
  const stored = new Map<string, Uint8Array>();
  const bucket = {
    async get(key: string, options: { range?: { offset: number; length: number } } = {}) {
      stats.gets.set(key, (stats.gets.get(key) ?? 0) + 1);
      stats.inFlight += 1;
      stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      stats.inFlight -= 1;
      const whole = blobs.get(key) ?? stored.get(key);
      if (whole === undefined) return null;
      const { range } = options;
      const bytes = range === undefined ? whole : whole.subarray(range.offset, range.offset + range.length);
      return {
        size: whole.length,
        body: new Blob([bytes as Uint8Array<ArrayBuffer>]).stream(),
        arrayBuffer: async () => bytes.slice().buffer,
        json: async () => JSON.parse(new TextDecoder().decode(bytes)),
      };
    },
    async head(key: string) {
      return stored.has(key) || blobs.has(key) ? {} : null;
    },
    async put(key: string, body: Uint8Array | string) {
      stats.puts += 1;
      stored.set(key, typeof body === 'string' ? encoder.encode(body) : body);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, stats, stored };
}

/** The bytes of the ZIP a bucket holds the index of, or of one byte range of it. */
async function zipOf(bucket: R2Bucket, sha256: string, range?: { offset: number; length: number }) {
  const index = await readArchiveIndex(bucket, sha256);
  return new Uint8Array(await new Response(archiveStream(bucket, (key) => key, index!, range)).arrayBuffer());
}

async function distributionOf(files: Record<string, Uint8Array>) {
  const blobs = new Map<string, Uint8Array>();
  const sources = [];
  for (const [path, bytes] of Object.entries(files)) {
    const sha256 = await sha256HexAsync(bytes);
    blobs.set(sha256, bytes);
    sources.push({ path, size: bytes.length, sha256 });
  }
  return { blobs, sources };
}

const files: Record<string, Uint8Array> = {
  'song/a.bms': encoder.encode('#TITLE Song\n#WAV01 kick.wav'),
  'song/kick.wav': encoder.encode('RIFF'.repeat(300)),
  'song/snare.wav': encoder.encode('RIFF'.repeat(500)),
  'song/bga.mpg': new Uint8Array(ARCHIVE_READ_AHEAD_FILE_BYTES + 10).fill(7),
  'song/same.wav': encoder.encode('RIFF'.repeat(300)),
};

describe('buildOriginalArchive', () => {
  test('describes the ZIP of the files without storing it, the same with or without the CRC-32s given', async () => {
    const { blobs, sources } = await distributionOf(files);
    const read = fakeBucket(blobs);
    const archive = await buildOriginalArchive(read.bucket, (sha256) => sha256, sources);
    // Only the index is stored: the ZIP is made of the files' blobs when it is read.
    expect([...read.stored.keys()]).toEqual([`archives/${archive.sha256}.json`]);
    expect(read.stored.get(archiveIndexKey(archive.sha256))!.length).toBeLessThan(1024);
    const zip = await zipOf(read.bucket, archive.sha256);
    expect(zip.length).toBe(archive.size);
    expect(await sha256HexAsync(zip)).toBe(archive.sha256);
    expect(unzipSync(zip)).toEqual(files);
    expect(archiveSizeOf((await readArchiveIndex(read.bucket, archive.sha256))!)).toBe(archive.size);

    const crc32s = new Map(sources.map((file) => [file.sha256, crc32Update(0, blobs.get(file.sha256)!)]));
    const given = fakeBucket(blobs);
    expect(await buildOriginalArchive(given.bucket, (sha256) => sha256, sources, undefined, crc32s)).toEqual(archive);
    // The same ZIP again stores nothing more.
    await buildOriginalArchive(given.bucket, (sha256) => sha256, sources, undefined, crc32s);
    expect(given.stats.puts).toBe(1);
  });

  test('serves any byte range of the ZIP from the stretches of the blobs it covers', async () => {
    const { blobs, sources } = await distributionOf(files);
    const read = fakeBucket(blobs);
    const archive = await buildOriginalArchive(read.bucket, (sha256) => sha256, sources);
    const zip = await zipOf(read.bucket, archive.sha256);
    const ranges = [
      { offset: 0, length: 1 },
      { offset: 10, length: 60 },
      { offset: 1500, length: ARCHIVE_READ_AHEAD_FILE_BYTES },
      { offset: zip.length - 30, length: 30 },
      { offset: zip.length - 400, length: 250 },
    ];
    for (const range of ranges) {
      expect(await zipOf(read.bucket, archive.sha256, range)).toEqual(
        zip.subarray(range.offset, range.offset + range.length),
      );
    }
    // The end of the ZIP is its directory: no blob is read for it.
    read.stats.gets.clear();
    await zipOf(read.bucket, archive.sha256, { offset: zip.length - 22, length: 22 });
    expect([...read.stats.gets.keys()]).toEqual([archiveIndexKey(archive.sha256)]);
  });

  test('rejects malformed indexes and streams empty files without reading their blobs', async () => {
    const { blobs, sources } = await distributionOf({ 'empty.txt': new Uint8Array(), ...files });
    const { bucket, stored, stats } = fakeBucket(blobs);
    const archive = await buildOriginalArchive(bucket, (hash) => hash, sources);
    stats.gets.clear();
    expect(unzipSync(await zipOf(bucket, archive.sha256))['empty.txt']).toEqual(new Uint8Array());
    expect(stats.gets.has(sources[0]!.sha256)).toBe(false);
    const key = archiveIndexKey(archive.sha256);
    for (const invalid of ['{', JSON.stringify({ version: 0, entries: [{ size: -1 }] })]) {
      stored.set(key, encoder.encode(invalid));
      expect(await readArchiveIndex(bucket, archive.sha256)).toBeNull();
    }
  });

  test('does not read an index of another version, and writes it anew when the ZIP is described again', async () => {
    const { blobs, sources } = await distributionOf(files);
    const { bucket, stored } = fakeBucket(blobs);
    const archive = await buildOriginalArchive(bucket, (hash) => hash, sources);
    const key = archiveIndexKey(archive.sha256);
    const index = await readArchiveIndex(bucket, archive.sha256);
    expect(index).toMatchObject({ version: 0 });
    for (const version of [1, undefined]) {
      stored.set(key, encoder.encode(JSON.stringify({ ...index, version })));
      expect(await readArchiveIndex(bucket, archive.sha256)).toBeNull();
      expect(await buildOriginalArchive(bucket, (hash) => hash, sources)).toEqual(archive);
      expect(await readArchiveIndex(bucket, archive.sha256)).toEqual(index);
    }
  });

  test('gives no index for a ZIP the bucket has none of', async () => {
    expect(await readArchiveIndex(fakeBucket(new Map()).bucket, 'f'.repeat(64))).toBeNull();
  });

  test('reads a file whose CRC-32 is given once instead of twice, and a shared content once for its CRC', async () => {
    const { blobs, sources } = await distributionOf(files);
    const without = fakeBucket(blobs);
    await buildOriginalArchive(without.bucket, (sha256) => sha256, sources);
    const kick = sources.find((file) => file.path === 'song/kick.wav')!.sha256;
    // Two paths share the content: one read for its CRC-32, then one per path for the ZIP's SHA-256.
    expect(without.stats.gets.get(kick)).toBe(1 + 2);

    const crc32s = new Map(sources.map((file) => [file.sha256, crc32Update(0, blobs.get(file.sha256)!)]));
    const given = fakeBucket(blobs);
    await buildOriginalArchive(given.bucket, (sha256) => sha256, sources, undefined, crc32s);
    const bms = sources.find((file) => file.path === 'song/a.bms')!.sha256;
    expect(given.stats.gets.get(bms)).toBe(1);
    expect(given.stats.gets.get(kick)).toBe(2);
  });

  test('keeps the next small files in flight while it reads', async () => {
    const many: Record<string, Uint8Array> = {};
    for (let index = 0; index < 20; index += 1)
      many[`song/${String(index).padStart(2, '0')}.wav`] = encoder.encode(`${index}`);
    const { blobs, sources } = await distributionOf(many);
    const read = fakeBucket(blobs);
    const archive = await buildOriginalArchive(read.bucket, (sha256) => sha256, sources);
    expect(read.stats.maxInFlight).toBeGreaterThan(1);
    expect(unzipSync(await zipOf(read.bucket, archive.sha256))).toEqual(many);
  });

  test('reports its steps up to the total', async () => {
    const { blobs, sources } = await distributionOf(files);
    const crc32s = new Map([[sources[0]!.sha256, crc32Update(0, blobs.get(sources[0]!.sha256)!)]]);
    const steps: [number, number][] = [];
    await buildOriginalArchive(
      fakeBucket(blobs).bucket,
      (sha256) => sha256,
      sources,
      async (done, total) => {
        steps.push([done, total]);
      },
      crc32s,
    );
    // Three contents lack a CRC-32 (two paths share one of them), then the five paths once.
    expect(steps.map(([, total]) => total)).toEqual(steps.map(() => 3 + 5));
    expect(steps.map(([done]) => done)).toEqual(Array.from({ length: 8 }, (_, index) => index));
  });
});

describe('crc32OfStream', () => {
  test('gives the CRC-32 of the bytes', async () => {
    const bytes = encoder.encode('123456789');
    expect(await crc32OfStream(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream())).toBe(0xcbf43926);
  });
});
