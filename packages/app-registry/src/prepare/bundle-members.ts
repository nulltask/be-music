import { blobSize } from '../storage/blob-read.ts';
import { storeSlice, RELAY_FILES_IN_FLIGHT, type RelayedStore } from '../storage/relay.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { R2_CONCURRENCY } from '../jobs/runner.ts';
import { blobKey } from '../storage/blob-key.ts';
import { BUNDLE_FILE_MAX_BYTES, type PreparedBundle } from './manifest.ts';

/**
 * A small asset may end up in any of several profiles, or in none. Until their layouts are known,
 * keep its verified bytes in the attempt's private preparation directory. A retry has its own keys.
 */
export function bundleMembers(bucket: R2Bucket, prefix: string) {
  const pending = new Map<string, number>();
  const temporary = (sha256: string) => `${prefix}/${sha256}`;
  return {
    destination(this: void, sha256: string, size: number) {
      if (size === 0 || size > BUNDLE_FILE_MAX_BYTES) return blobKey(sha256);
      pending.set(sha256, size);
      return temporary(sha256);
    },
    key(this: void, sha256: string) {
      return pending.has(sha256) ? temporary(sha256) : blobKey(sha256);
    },
    async finish(
      bundles: Iterable<Omit<PreparedBundle, 'id'>>,
      cache: ReadonlyMap<string, Uint8Array>,
      keepLease: () => Promise<void>,
      relay?: RelayedStore,
    ) {
      const locations = new Map<string, Record<string, string>>();
      for (const bundle of bundles) {
        for (const [sha256, offset] of bundle.offsets) {
          const size = pending.get(sha256);
          if (size === undefined || locations.has(sha256)) continue;
          locations.set(sha256, {
            bundle: bundle.sha256,
            bytes: String(bundle.size),
            offset: String(offset),
            length: String(size),
          });
        }
      }
      const entries = [...pending];
      const save = async ([sha256, size]: [string, number]) => {
        await keepLease();
        const key = blobKey(sha256);
        const customMetadata = locations.get(sha256);
        if (customMetadata !== undefined) {
          // Never replace an existing object. In particular a member may itself be another bundle.
          if (relay !== undefined) {
            await relay.put({ key, slice: customMetadata });
            return;
          }
          await storeSlice(bucket, key, customMetadata);
          return;
        }
        const bytes = cache.get(sha256) ?? (await (await bucket.get(temporary(sha256)))?.arrayBuffer());
        if (bytes?.byteLength !== size) throw new Error(`Missing temporary file ${sha256}.`);
        const stored = await bucket.put(key, bytes, { sha256, onlyIf: { etagDoesNotMatch: '*' } });
        if (stored === null && (await blobSize(bucket, key)) !== size)
          throw new Error(`Existing blob ${key} is unavailable.`);
      };
      await runWithConcurrency(
        entries.filter(([hash]) => locations.has(hash)),
        relay ? RELAY_FILES_IN_FLIGHT : R2_CONCURRENCY,
        save,
      );
      await runWithConcurrency(
        entries.filter(([hash]) => !locations.has(hash)),
        R2_CONCURRENCY,
        save,
      );
      const keys = [...pending.keys()].map(temporary);
      for (let i = 0; i < keys.length; i += 500) await bucket.delete(keys.slice(i, i + 500));
      pending.clear();
    },
  };
}
