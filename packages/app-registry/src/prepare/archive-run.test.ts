import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import { ARCHIVE_READ_AHEAD_FILE_BYTES, buildOriginalArchive, crc32OfStream } from './archive-run.ts';
import { crc32Update } from './original-archive.ts';

const encoder = new TextEncoder();

/** A bucket of blobs keyed by SHA-256 that counts its reads and how many are in flight at once. */
function fakeBucket(blobs: Map<string, Uint8Array>) {
  const stats = { gets: new Map<string, number>(), inFlight: 0, maxInFlight: 0, puts: 0 };
  const stored = new Map<string, Uint8Array>();
  const bucket = {
    async get(key: string) {
      stats.gets.set(key, (stats.gets.get(key) ?? 0) + 1);
      stats.inFlight += 1;
      stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      stats.inFlight -= 1;
      const bytes = blobs.get(key);
      if (bytes === undefined) return null;
      return {
        size: bytes.length,
        body: new Blob([bytes as Uint8Array<ArrayBuffer>]).stream(),
        arrayBuffer: async () => bytes.slice().buffer,
      };
    },
    async head(key: string) {
      return stored.has(key) ? {} : null;
    },
    async put(key: string, body: Uint8Array) {
      stats.puts += 1;
      stored.set(key, body);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, stats, stored };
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
  test('stores the ZIP of the files, the same with or without the CRC-32s given', async () => {
    const { blobs, sources } = await distributionOf(files);
    const read = fakeBucket(blobs);
    const archive = await buildOriginalArchive(read.bucket, (sha256) => sha256, sources);
    expect(unzipSync(read.stored.get(archive.sha256)!)).toEqual(files);

    const crc32s = new Map(sources.map((file) => [file.sha256, crc32Update(0, blobs.get(file.sha256)!)]));
    const given = fakeBucket(blobs);
    expect(await buildOriginalArchive(given.bucket, (sha256) => sha256, sources, undefined, crc32s)).toEqual(archive);
  });

  test('reads a file whose CRC-32 is given twice instead of three times, and a shared content once for its CRC', async () => {
    const { blobs, sources } = await distributionOf(files);
    const without = fakeBucket(blobs);
    await buildOriginalArchive(without.bucket, (sha256) => sha256, sources);
    const kick = sources.find((file) => file.path === 'song/kick.wav')!.sha256;
    // Two paths share the content: one read for its CRC-32, then one per path in each of the two passes.
    expect(without.stats.gets.get(kick)).toBe(1 + 2 * 2);

    const crc32s = new Map(sources.map((file) => [file.sha256, crc32Update(0, blobs.get(file.sha256)!)]));
    const given = fakeBucket(blobs);
    await buildOriginalArchive(given.bucket, (sha256) => sha256, sources, undefined, crc32s);
    const bms = sources.find((file) => file.path === 'song/a.bms')!.sha256;
    expect(given.stats.gets.get(bms)).toBe(2);
    expect(given.stats.gets.get(kick)).toBe(2 * 2);
  });

  test('keeps the next small files in flight while it reads', async () => {
    const many: Record<string, Uint8Array> = {};
    for (let index = 0; index < 20; index += 1)
      many[`song/${String(index).padStart(2, '0')}.wav`] = encoder.encode(`${index}`);
    const { blobs, sources } = await distributionOf(many);
    const read = fakeBucket(blobs);
    const archive = await buildOriginalArchive(read.bucket, (sha256) => sha256, sources);
    expect(read.stats.maxInFlight).toBeGreaterThan(1);
    expect(unzipSync(read.stored.get(archive.sha256)!)).toEqual(many);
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
    // Three contents lack a CRC-32 (two paths share one of them), then five paths in each of the two passes.
    expect(steps.map(([, total]) => total)).toEqual(steps.map(() => 3 + 5 * 2));
    expect(steps.map(([done]) => done)).toEqual(Array.from({ length: 13 }, (_, index) => index));
  });
});

describe('crc32OfStream', () => {
  test('gives the CRC-32 of the bytes', async () => {
    const bytes = encoder.encode('123456789');
    expect(await crc32OfStream(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream())).toBe(0xcbf43926);
  });
});
