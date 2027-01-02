import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';
import { crc32Update } from '../prepare/original-archive.ts';
import { archiveIndexKey, blobKey } from '../storage/blob-key.ts';
import {
  packageArchiveDigest,
  packageArchiveLayout,
  packageArchiveStream,
  packageEntries,
  packageFolders,
} from './archive.ts';

const encoder = new TextEncoder();

function bucketOf(objects: Map<string, Uint8Array>): R2Bucket {
  return {
    async get(key: string, options: { range?: { offset: number; length: number } } = {}) {
      const whole = objects.get(key);
      if (whole === undefined) return null;
      const { offset, length } = options.range ?? { offset: 0, length: whole.length };
      const bytes = whole.slice(offset, offset + length);
      return {
        size: whole.length,
        body: new Blob([bytes]).stream(),
        arrayBuffer: async () => bytes.buffer,
        json: async () => JSON.parse(new TextDecoder().decode(bytes)),
      };
    },
    async head(key: string) {
      const whole = objects.get(key);
      return whole === undefined ? null : { size: whole.length };
    },
  } as unknown as R2Bucket;
}

/** A bucket of the given tracks' ZIP indexes and blobs, and the Package's sources over them. */
function tracksOf(tracks: Record<string, Record<string, string>>) {
  const objects = new Map<string, Uint8Array>();
  const sources = Object.entries(tracks).map(([folder, files], at) => {
    const entries = Object.entries(files).map(([path, text]) => {
      const bytes = encoder.encode(text);
      const sha256 = sha256HexOfBytes(bytes);
      objects.set(blobKey(sha256), bytes);
      return { path, size: bytes.length, crc32: crc32Update(0, bytes), sha256 };
    });
    const sha256 = String(at).padStart(64, '0');
    objects.set(archiveIndexKey(sha256), encoder.encode(JSON.stringify({ version: 0, entries })));
    return { folder, sha256 };
  });
  return { bucket: bucketOf(objects), sources };
}

const bytesOf = async (stream: ReadableStream<Uint8Array>) => new Uint8Array(await new Response(stream).arrayBuffer());

describe('packageArchiveStream', () => {
  const { bucket, sources } = tracksOf({
    One: { 'a.bms': '#TITLE One', 'empty.txt': '', 'kick.wav': 'RIFF'.repeat(20) },
    二: { 'root/b.bms': '#TITLE 二', 'root/bga/x.png': 'PNG' },
  });

  test('puts the files of each track in its folder, and is as long as the layout says', async () => {
    const layout = await packageArchiveLayout(bucket, sources);
    const zip = await bytesOf(packageArchiveStream(bucket, layout));
    expect(zip.length).toBe(layout.size);
    const files = Object.entries(unzipSync(zip)).map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]);
    expect(files).toEqual([
      ['One/a.bms', '#TITLE One'],
      ['One/empty.txt', ''],
      ['One/kick.wav', 'RIFF'.repeat(20)],
      ['二/b.bms', '#TITLE 二'],
      ['二/bga/x.png', 'PNG'],
    ]);
  });

  test('gives any byte range', async () => {
    const layout = await packageArchiveLayout(bucket, sources);
    const zip = await bytesOf(packageArchiveStream(bucket, layout));
    for (let offset = 0; offset < zip.length; offset += 13) {
      for (const length of [1, 30, 200, zip.length]) {
        const part = await bytesOf(packageArchiveStream(bucket, layout, { offset, length }));
        expect(part, `${offset}+${length}`).toEqual(zip.subarray(offset, offset + length));
      }
    }
  });

  test('fails when an index is missing rather than leaving the track out', async () => {
    await expect(packageArchiveLayout(bucket, [{ folder: 'x', sha256: 'f'.repeat(64) }])).rejects.toThrow('is missing');
  });

  test('has a digest that follows its tracks and their folders', async () => {
    const digest = await packageArchiveDigest(sources);
    expect(await packageArchiveDigest([...sources])).toBe(digest);
    expect(await packageArchiveDigest(sources.slice(1))).not.toBe(digest);
    expect(await packageArchiveDigest(sources.map((source) => ({ ...source, folder: 'x' })))).not.toBe(digest);
  });
});

describe('packageFolders', () => {
  const folder = (title: string, artist = '') => packageFolders([{ title, artist }])[0]!;

  test('names a folder after the artist and the title, without what file systems refuse', () => {
    expect(folder('Song', 'Ann')).toBe('[Ann] Song');
    expect(folder('../a/b:c*?"<>|\\d\n')).toBe('.._a_b_c_______d_');
    expect(folder('Wait... ')).toBe('Wait');
    expect(folder(' .. ')).toBe('track');
    expect(folder('CON')).toBe('_CON');
    expect(folder('nul.txt')).toBe('_nul.txt');
  });

  test('numbers folders that differ only in case, past a name already taken', () => {
    const tracks = ['Song', 'Song (2)', 'SONG'].map((title) => ({ title, artist: '' }));
    expect(packageFolders(tracks)).toEqual(['Song', 'Song (2)', 'SONG (3)']);
  });

  test('cuts a long name between characters', () => {
    expect(folder('曲'.repeat(100))).toBe('曲'.repeat(66));
  });
});

describe('packageEntries', () => {
  const paths = (...names: string[]) =>
    packageEntries(
      'F',
      names.map((path) => ({ path, size: 0, crc32: 0, sha256: '' })),
    ).map((entry) => entry.path);

  test('takes the place of a folder that holds every file, and of no other', () => {
    expect(paths('song/a.bms', 'song/b/c.wav')).toEqual(['F/a.bms', 'F/b/c.wav']);
    expect(paths('song/a.bms', 'readme.txt')).toEqual(['F/song/a.bms', 'F/readme.txt']);
    expect(paths('song/a.bms', 'songs/b.wav')).toEqual(['F/song/a.bms', 'F/songs/b.wav']);
  });
});
