import { blobKey } from './blob-key.ts';

interface Slice {
  key: string;
  offset: number;
  size: number;
  bundleSize: number;
}

// Only Registry writes this metadata. Bundles are always stored whole, never as chains of slices.
export function sliceOf(object: R2Object): Slice | undefined {
  const meta = object.customMetadata;
  if (meta?.bundle === undefined) return undefined;
  const offset = Number(meta.offset);
  const size = Number(meta.length);
  const bundleSize = Number(meta.bytes);
  if (
    object.size !== 0 ||
    !/^[a-f0-9]{64}$/.test(meta.bundle) ||
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(size) ||
    !Number.isSafeInteger(bundleSize) ||
    offset < 0 ||
    size <= 0 ||
    offset + size > bundleSize
  )
    throw new Error('Invalid bundle slice.');
  return { key: blobKey(meta.bundle), offset, size, bundleSize };
}

/** Logical size of a file, including verification of the backing bundle for a slice. */
export async function blobSize(bucket: R2Bucket, key: string): Promise<number | null> {
  const head = await bucket.head(key);
  if (head === null) return null;
  const slice = sliceOf(head);
  if (slice === undefined) return head.size;
  return (await bucket.head(slice.key))?.size === slice.bundleSize ? slice.size : null;
}

export type BlobBody = Pick<R2ObjectBody, 'body' | 'arrayBuffer' | 'size'>;

/** A file's bytes, with ranges relative to the file and never to the whole bundle. */
export async function readBlob(
  bucket: R2Bucket,
  key: string,
  range?: { offset: number; length: number },
): Promise<BlobBody | null> {
  const object = range === undefined ? await bucket.get(key) : await bucket.head(key);
  if (object === null) return null;
  let slice = sliceOf(object);
  if (slice === undefined) {
    if (range === undefined) return object as R2ObjectBody;
    // Migration can replace the whole file between HEAD and GET. On a failed precondition R2 returns
    // the new metadata without a body, so resolve the range against that bundle instead.
    const part = await bucket.get(key, { range, onlyIf: { etagMatches: object.etag } });
    if (!part || 'body' in part) return part;
    slice = sliceOf(part);
    if (!slice) return null;
  } else if (range === undefined) await (object as R2ObjectBody).body.cancel();
  const { offset, length } = range ?? { offset: 0, length: slice.size };
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length <= 0 ||
    offset + length > slice.size
  )
    throw new RangeError('Range outside bundle slice.');
  const part = await bucket.get(slice.key, { range: { offset: slice.offset + offset, length } });
  if (part === null) return null;
  if (part.size !== slice.bundleSize) {
    await part.body.cancel();
    return null;
  }
  return {
    size: slice.size,
    get body() {
      return part.body;
    },
    arrayBuffer: () => part.arrayBuffer(),
  };
}
