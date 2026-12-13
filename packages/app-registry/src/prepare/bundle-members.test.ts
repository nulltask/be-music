import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { blobKey } from '../storage/blob-key.ts';
import { blobSize, readBlob } from '../storage/blob-read.ts';
import { startTestBindings } from '../test-support/support.ts';
import { bundleMembers } from './bundle-members.ts';
import { BUNDLE_FILE_MAX_BYTES } from './manifest.ts';

let bucket: R2Bucket;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const bindings = await startTestBindings();
  bucket = bindings.env.ARTIFACTS!;
  dispose = bindings.dispose;
}, 60000);
afterAll(() => dispose());

test('preserves a full object, shares a slice between preparations and keeps an unbundled file', async () => {
  const original = sha256Hex('abc');
  const member = sha256Hex('def');
  const single = sha256Hex('xyz');
  const bundle = sha256Hex('abcdef');
  const key = blobKey(member);
  await bucket.put(blobKey(original), 'abc');
  await bucket.put(blobKey(bundle), 'abcdef');
  const files = bundleMembers(bucket, 'attempt');
  expect(files.destination('empty', 0)).toBe(blobKey('empty'));
  expect(files.destination('large', BUNDLE_FILE_MAX_BYTES + 1)).toBe(blobKey('large'));
  await bucket.put(files.destination(original, 3), 'abc');
  await bucket.put(files.destination(member, 3), 'def');
  await bucket.put(files.destination(single, 3), 'xyz');
  expect(files.key(member)).toBe(`attempt/${member}`);
  await files.finish(
    [
      {
        sha256: bundle,
        size: 6,
        offsets: new Map([
          [original, 0],
          [member, 3],
        ]),
      },
    ],
    new Map(),
    async () => {},
  );
  expect(files.key(member)).toBe(key);
  expect((await bucket.list({ prefix: 'attempt/' })).objects).toEqual([]);
  expect(await (await bucket.get(blobKey(original)))!.text()).toBe('abc');
  expect(await (await bucket.get(blobKey(single)))!.text()).toBe('xyz');
  expect(await bucket.head(key)).toMatchObject({
    size: 0,
    customMetadata: { bundle, offset: '3', length: '3', bytes: '6' },
  });
  const another = sha256Hex('defxyz');
  await bucket.put(blobKey(another), 'defxyz');
  await bucket.put(files.destination(member, 3), 'def');
  await files.finish(
    [
      {
        sha256: another,
        size: 6,
        offsets: new Map([
          [member, 0],
          [single, 3],
        ]),
      },
    ],
    new Map(),
    async () => {},
  );
  expect((await bucket.head(key))?.customMetadata?.bundle).toBe(bundle);
  expect(await blobSize(bucket, key)).toBe(3);
  expect(new TextDecoder().decode(await (await readBlob(bucket, key, { offset: 1, length: 2 }))!.arrayBuffer())).toBe(
    'ef',
  );
  await expect(readBlob(bucket, key, { offset: 1, length: 3 })).rejects.toThrow(RangeError);
  await bucket.delete(blobKey(bundle));
  expect(await blobSize(bucket, key)).toBeNull();
  expect(await readBlob(bucket, key)).toBeNull();
});

test('refuses invalid slice metadata before reading the bundle', async () => {
  const key = blobKey(sha256Hex('bad'));
  await bucket.put(key, '', { customMetadata: { bundle: 'a'.repeat(64), bytes: '4', offset: '3', length: '2' } });
  await expect(blobSize(bucket, key)).rejects.toThrow('Invalid bundle slice');
});
