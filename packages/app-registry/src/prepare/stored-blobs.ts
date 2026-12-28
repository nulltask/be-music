/**
 * Reading back the small blobs a preparation stored (docs/registry-spec.md section 5.4). The ZIPs and the Bemuse
 * export take every file of the draft again, and a BMS is mostly small files: read one by one they cost a request
 * each, and the requests, not the bytes, are what the job waits for. A small file is therefore taken from memory when
 * the preparation still holds it, and otherwise from the bundle that holds it, which is one request for hundreds of
 * files.
 */

/** A stored bundle as the reader needs it: its blob, and where each file it holds starts, by the file's SHA-256. */
export interface ReadableBundle {
  sha256: string;
  size: number;
  offsets: ReadonlyMap<string, number>;
}

/** Bundles kept in memory at once: a reader walks the files in the bundles' order, so each of two holds one or two. */
export const BUNDLE_READ_CACHE = 4;

export interface StoredBlobReader {
  /**
   * The bytes of the blob `sha256`, `size` bytes long, when they are in memory or in a known bundle; undefined when
   * the blob has to be read on its own. The bytes may be a view into a bundle: they are not to be changed.
   */
  small(sha256: string, size: number): Promise<Uint8Array> | undefined;
  /**
   * As `small`, from memory alone: for a reader that does not walk the files in the bundles' order (the Bemuse
   * chunks take the largest first), which would read a whole bundle for one file again and again.
   */
  kept(sha256: string, size: number): Uint8Array | undefined;
  /** Makes the files of `bundles` readable from them. A file already known keeps the bundle it has. */
  add(bundles: Iterable<ReadableBundle>): void;
  /** Lets go of the bundles in memory, once the readers are done. */
  clear(): void;
}

/**
 * A reader over `cache` (blobs the preparation kept in memory, by SHA-256) and the bundles given to `add`. A bundle is
 * read whole through `r2` once and shared by the reads that wait for it; the `BUNDLE_READ_CACHE` bundles used last
 * stay in memory.
 */
export function storedBlobReader(input: {
  bucket: R2Bucket;
  blobKey: (sha256: string) => string;
  r2: <T>(task: () => Promise<T>) => Promise<T>;
  cache?: ReadonlyMap<string, Uint8Array>;
}): StoredBlobReader {
  const { bucket, blobKey, r2, cache } = input;
  const places = new Map<string, { bundle: ReadableBundle; offset: number }>();
  // In the order last used: a Map keeps insertion order, and a bundle read again is inserted again.
  const loaded = new Map<string, Promise<Uint8Array>>();
  const load = (bundle: ReadableBundle): Promise<Uint8Array> => {
    let bytes = loaded.get(bundle.sha256);
    if (bytes === undefined) {
      bytes = r2(async () => {
        const object = await bucket.get(blobKey(bundle.sha256));
        const body = object === null ? undefined : new Uint8Array(await object.arrayBuffer());
        if (body?.length !== bundle.size)
          throw new Error(`The bundle ${bundle.sha256} is missing or has another size.`);
        return body;
      });
      // A read that failed is not kept, so the next one tries again; awaited by whoever asked.
      bytes.catch(() => {
        if (loaded.get(bundle.sha256) === bytes) loaded.delete(bundle.sha256);
      });
    } else {
      loaded.delete(bundle.sha256);
    }
    loaded.set(bundle.sha256, bytes);
    for (const key of loaded.keys()) {
      if (loaded.size <= BUNDLE_READ_CACHE) break;
      loaded.delete(key);
    }
    return bytes;
  };
  const kept = (sha256: string, size: number) => {
    const bytes = cache?.get(sha256);
    return bytes?.length === size ? bytes : undefined;
  };
  return {
    kept,
    small(sha256, size) {
      const bytes = kept(sha256, size);
      if (bytes !== undefined) return Promise.resolve(bytes);
      const place = places.get(sha256);
      if (place === undefined || place.offset + size > place.bundle.size) return undefined;
      return load(place.bundle).then((bytes) => bytes.subarray(place.offset, place.offset + size));
    },
    clear() {
      loaded.clear();
    },
    add(bundles) {
      for (const bundle of bundles) {
        for (const [sha256, offset] of bundle.offsets) {
          if (!places.has(sha256)) places.set(sha256, { bundle, offset });
        }
      }
    },
  };
}
