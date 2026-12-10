import { describe, expect, test } from 'vite-plus/test';
import { BUNDLE_READ_CACHE, storedBlobReader, type ReadableBundle } from './stored-blobs.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** A bucket of `blobs/<name>` objects that counts its reads. */
function fakeBucket(objects: Record<string, string>) {
  const gets: string[] = [];
  const bucket = {
    get: async (key: string) => {
      gets.push(key);
      const text = objects[key];
      return text === undefined ? null : { arrayBuffer: async () => bytesOf(text).buffer };
    },
  } as unknown as R2Bucket;
  return { bucket, gets };
}

const blobKey = (sha256: string) => `blobs/${sha256}`;
const r2 = <T>(task: () => Promise<T>) => task();
const bundle = (sha256: string, files: Record<string, string>): { bundle: ReadableBundle; text: string } => {
  const offsets = new Map<string, number>();
  let text = '';
  for (const [name, body] of Object.entries(files)) {
    offsets.set(name, text.length);
    text += body;
  }
  return { bundle: { sha256, size: text.length, offsets }, text };
};

describe('storedBlobReader', () => {
  test('takes a file from memory first, then from its bundle, which it reads once for all its files', async () => {
    const one = bundle('b1', { a: 'alpha', b: 'beta' });
    const { bucket, gets } = fakeBucket({ 'blobs/b1': one.text });
    const reader = storedBlobReader({ bucket, blobKey, r2, cache: new Map([['m', bytesOf('memory')]]) });
    reader.add([one.bundle]);
    expect(textOf(await reader.small('m', 6)!)).toBe('memory');
    const [a, b] = await Promise.all([reader.small('a', 5)!, reader.small('b', 4)!]);
    expect([textOf(a), textOf(b)]).toEqual(['alpha', 'beta']);
    expect(gets).toEqual(['blobs/b1']);
    // A file no bundle holds is the caller's to read.
    expect(reader.small('z', 1)).toBeUndefined();
  });

  test('answers from memory alone when asked for what is kept', async () => {
    const one = bundle('b1', { a: 'alpha' });
    const { bucket, gets } = fakeBucket({ 'blobs/b1': one.text });
    const reader = storedBlobReader({ bucket, blobKey, r2, cache: new Map([['m', bytesOf('memory')]]) });
    reader.add([one.bundle]);
    expect(textOf(reader.kept('m', 6)!)).toBe('memory');
    expect(reader.kept('a', 5)).toBeUndefined();
    expect(gets).toEqual([]);
  });

  test('keeps the bundles used last and reads an older one again', async () => {
    const bundles = Array.from({ length: BUNDLE_READ_CACHE + 1 }, (_, index) =>
      bundle(`b${index}`, { [`f${index}`]: `file ${index}` }),
    );
    const { bucket, gets } = fakeBucket(
      Object.fromEntries(bundles.map((made) => [`blobs/${made.bundle.sha256}`, made.text])),
    );
    const reader = storedBlobReader({ bucket, blobKey, r2 });
    reader.add(bundles.map((made) => made.bundle));
    for (const index of bundles.keys()) expect(textOf(await reader.small(`f${index}`, 6)!)).toBe(`file ${index}`);
    expect(gets).toHaveLength(BUNDLE_READ_CACHE + 1);
    await reader.small(`f${BUNDLE_READ_CACHE}`, 6);
    expect(gets).toHaveLength(BUNDLE_READ_CACHE + 1);
    await reader.small('f0', 6);
    expect(gets.at(-1)).toBe('blobs/b0');
    reader.clear();
    await reader.small('f0', 6);
    expect(gets).toHaveLength(BUNDLE_READ_CACHE + 3);
  });

  test('keeps the bundle a file already has, and tries a failed read again', async () => {
    const first = bundle('b1', { a: 'alpha' });
    const second = bundle('b2', { a: 'alpha', c: 'gamma' });
    const objects: Record<string, string> = { 'blobs/b2': second.text };
    const { bucket, gets } = fakeBucket(objects);
    const reader = storedBlobReader({ bucket, blobKey, r2 });
    reader.add([first.bundle]);
    reader.add([second.bundle]);
    await expect(reader.small('a', 5)).rejects.toThrow('missing or has another size');
    objects['blobs/b1'] = first.text;
    expect(textOf(await reader.small('a', 5)!)).toBe('alpha');
    expect(gets).toEqual(['blobs/b1', 'blobs/b1']);
  });
});
