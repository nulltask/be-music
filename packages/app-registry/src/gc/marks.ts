import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { Problem } from '../http/problem.ts';
import { isArchiveRole } from '../releases/archive-rights.ts';
import { releaseBlobsOf } from '../releases/stamp.ts';

/** The most marks held at once: it bounds the memory of a report, not the number of objects inspected. */
export const MAX_STORAGE_MARKS = 100_000;

/** The answer to storage whose references cannot all be verified: a report is complete or it is not given. */
export const incompleteStorage = () =>
  new Problem(409, 'artifact-missing', 'The Registry could not verify all storage references.');

/**
 * The blobs the Registry's records refer to, gathered as the records are read. It reads nothing itself: the caller
 * walks the tables and the bucket and hands over each manifest, hash and object.
 */
export class StorageMarks {
  /** Blobs a record names as files, and ZIPs it names as archives. */
  readonly live = new Set<string>();
  readonly zips = new Set<string>();
  /** The bundles the marked blobs are slices of, by key, with the size each must have. */
  private readonly bundles = new Map<string, number>();
  private readonly limit: number;

  constructor(limit = MAX_STORAGE_MARKS) {
    this.limit = limit;
  }

  mark(hash: string, archive = false): void {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw incompleteStorage();
    (archive ? this.zips : this.live).add(hash);
    if (this.live.size + this.zips.size > this.limit)
      throw new Problem(503, 'storage-unavailable', 'The storage report exceeds the reference limit.');
  }

  /** Marks every blob a release needs. Undelivered originals have no `release_blobs` row, so its sources count too. */
  markManifest(manifest: BMSReleaseManifestV0): void {
    for (const file of manifest.sourceFiles) this.mark(file.sha256);
    for (const blob of releaseBlobsOf(manifest)) this.mark(blob.sha256, isArchiveRole(blob.role));
    for (const profile of manifest.profiles)
      for (const asset of profile.assets) {
        if (asset.bundleSlice) this.mark(asset.bundleSlice.sha256);
      }
  }

  has(hash: string): boolean {
    return this.live.has(hash) || this.zips.has(hash);
  }

  /** Marks the bundle a needed blob is a slice of. Two slices of one bundle must agree on its size. */
  needBundle(slice: { key: string; bundleSize: number }): void {
    const previous = this.bundles.get(slice.key);
    if (previous !== undefined && previous !== slice.bundleSize) throw incompleteStorage();
    this.bundles.set(slice.key, slice.bundleSize);
  }

  /**
   * Takes a stored object off the marks still to be met, and says whether a record refers to it: undefined when its key
   * (`hash` undefined) names no blob. A bundle must have the size its slices say.
   */
  meet(object: { key: string; size: number }, hash: string | undefined): boolean | undefined {
    const expected = this.bundles.get(object.key);
    if (expected !== undefined && object.size !== expected) throw incompleteStorage();
    this.bundles.delete(object.key);
    if (hash === undefined) return undefined;
    const referenced = this.has(hash) || expected !== undefined;
    this.live.delete(hash);
    return referenced;
  }

  /** Whether every marked blob and bundle was met. */
  get met(): boolean {
    return this.live.size === 0 && this.bundles.size === 0;
  }
}
