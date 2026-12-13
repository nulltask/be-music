import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import * as v from 'valibot';
import { auditStatement } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { R2_CONCURRENCY } from '../jobs/runner.ts';
import { readIntake } from '../operations/intake.ts';
import { archiveDigest, describeArchive, readArchiveIndex } from '../prepare/archive-run.ts';
import { compactArchiveFiles } from '../prepare/compact-archive.ts';
import { BUNDLE_FILE_MAX_BYTES, BUNDLE_MAX_BYTES, type DeliveredFile } from '../prepare/manifest.ts';
import { archiveIndexKey, blobKey } from '../storage/blob-key.ts';
import { inspectStorage, storageManifest } from './report.ts';

export const migrationSchema = v.strictObject({
  kind: v.picklist(['archives', 'files']),
  after: v.optional(v.pipe(v.string(), v.regex(/^[a-f0-9]{64}(?:[a-f0-9]{64})?$/))),
  apply: v.optional(v.boolean(), false),
});

interface ArchiveSource {
  key: string;
  draft: boolean;
  compact: boolean;
}
interface Member {
  bundle: string;
  bytes: number;
  offset: number;
  length: number;
}
const mismatch = () =>
  new Problem(409, 'artifact-missing', 'The stored and reconstructed content could not be verified.');

// Collect locations only. Retaining every parsed manifest would exhaust the Worker heap.
function locations(kind: 'archives' | 'files') {
  const archives = new Map<string, ArchiveSource>();
  const members = new Map<string, Member>();
  const releases = new Map<string, string>();
  const bundles = new Set<string>();
  const whole = new Set<string>();
  const visitor = {
    manifest(value: BMSReleaseManifestV0, key: string, draft: boolean) {
      if (kind === 'archives') {
        if (!draft && !releases.has(value.releaseId)) releases.set(value.releaseId, key);
        const { originalArchive, compactArchive } = value.distributions ?? {};
        if (originalArchive) archives.set(originalArchive.sha256, { key, draft, compact: false });
        if (compactArchive) archives.set(compactArchive.sha256, { key, draft, compact: true });
      }
      for (const profile of value.profiles) {
        const byId = new Map((profile.bundles ?? []).map(({ id, blob }) => [id, blob]));
        for (const blob of byId.values()) bundles.add(blob.sha256);
        if (kind !== 'files') continue;
        for (const { bundleSlice: slice } of profile.assets) {
          if (!slice || members.has(slice.sha256)) continue;
          const blob = byId.get(slice.bundleId);
          if (!blob) throw mismatch();
          members.set(slice.sha256, {
            bundle: blob.sha256,
            bytes: blob.size,
            offset: slice.offset,
            length: slice.length,
          });
        }
      }
    },
    archive(hash: string, releaseId: string, role: string) {
      const key = releases.get(releaseId);
      if (key && !archives.has(hash)) archives.set(hash, { key, draft: false, compact: role === 'compact-archive' });
    },
    bundle(hash: string) {
      bundles.add(hash);
    },
    ordinary(hashes: ReadonlySet<string>) {
      // A ZIP can itself be a source, an index entry or a claimed upload.
      for (const hash of archives.keys()) if (hashes.has(hash)) archives.delete(hash);
    },
    whole(hash: string) {
      if (archives.has(hash) || members.has(hash)) whole.add(hash);
    },
  };
  return { archives, members, visitor, eligible: (hash: string) => whole.has(hash) && !bundles.has(hash) };
}

function archiveFiles(manifest: BMSReleaseManifestV0, compact: boolean) {
  // An add-on's downloaded ZIP omits assets borrowed from its base. Backfills used all originals.
  const files =
    manifest.rights.originalDownload && manifest.distributions?.originalArchive
      ? manifest.sourceFiles.filter((file) => file.url !== undefined)
      : manifest.sourceFiles;
  if (!compact) return files;
  const sources = new Map(files.map((file) => [file.path, file.sha256]));
  const converted = new Map<string, DeliveredFile>();
  for (const asset of manifest.profiles.find((profile) => profile.id === 'native-web')?.assets ?? []) {
    const source = sources.get(asset.sourcePath);
    const file = asset.blob ?? asset.bundleSlice;
    if (source && file.sha256 !== source)
      converted.set(source, {
        sha256: file.sha256,
        size: 'size' in file ? file.size : file.length,
        mediaType: file.mediaType,
      });
  }
  return compactArchiveFiles(files, converted);
}

async function verifyStoredZIP(bucket: R2Bucket, hash: string, size: number) {
  const object = await bucket.get(blobKey(hash));
  if (!object || object.size !== size) throw mismatch();
  if ((await archiveDigest(object.body)) !== hash) throw mismatch();
  return object.etag;
}

type Guard = () => Promise<void>;
async function migrateArchive(db: D1Database, bucket: R2Bucket, hash: string, source: ArchiveSource, guard?: Guard) {
  const manifest = await storageManifest(bucket, source.key, source.draft);
  const { index, size, sha256 } = await describeArchive(bucket, blobKey, archiveFiles(manifest, source.compact));
  if (sha256 !== hash) throw mismatch();
  const etag = await verifyStoredZIP(bucket, hash, size);
  const key = archiveIndexKey(hash);
  const json = JSON.stringify(index);
  const existing = await bucket.head(key);
  if (existing && JSON.stringify(await readArchiveIndex(bucket, hash)) !== json) throw mismatch();
  if (guard) {
    await guard();
    if (!existing)
      await bucket.put(key, json, {
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: 'application/json' },
      });
    // A retry after interruption may find both representations. Never replace a conflicting index.
    if (JSON.stringify(await readArchiveIndex(bucket, hash)) !== json) throw mismatch();
    await db.prepare('update blobs set r2_key=? where sha256=? and r2_key=?').bind(key, hash, blobKey(hash)).run();
    await guard();
    if ((await bucket.head(blobKey(hash)))?.etag !== etag) throw mismatch();
    await bucket.delete(blobKey(hash));
  }
  return size - (existing ? 0 : new TextEncoder().encode(json).length);
}

async function verifiedBytes(bucket: R2Bucket, hash: string, size: number) {
  const object = await bucket.get(blobKey(hash));
  if (!object || object.size !== size || size <= 0 || size > BUNDLE_MAX_BYTES) throw mismatch();
  const bytes = new Uint8Array(await object.arrayBuffer());
  if ((await sha256HexAsync(bytes)) !== hash) throw mismatch();
  return { bytes, etag: object.etag };
}

async function migrateFiles(bucket: R2Bucket, files: [string, Member][], guard?: Guard) {
  const groups = new Map<string, [string, Member][]>();
  for (const entry of files) {
    const hash = entry[1].bundle;
    const group = groups.get(hash) ?? [];
    group.push(entry);
    groups.set(hash, group);
  }
  let saved = 0;
  const writes: { hash: string; etag: string; metadata: Record<string, string> }[] = [];
  for (const [bundle, group] of groups) {
    const { bytes } = await verifiedBytes(bucket, bundle, group[0]![1].bytes);
    await runWithConcurrency(group, R2_CONCURRENCY, async ([hash, member]) => {
      const { length, offset } = member;
      if (
        member.bytes !== bytes.length ||
        length > BUNDLE_FILE_MAX_BYTES ||
        offset + length > bytes.length ||
        (await sha256HexAsync(bytes.subarray(offset, offset + length))) !== hash
      )
        throw mismatch();
      const { etag } = await verifiedBytes(bucket, hash, length);
      writes.push({
        hash,
        etag,
        metadata: { bundle, bytes: String(bytes.length), offset: String(offset), length: String(length) },
      });
      saved += length;
    });
  }
  if (guard) {
    await guard();
    await runWithConcurrency(writes, R2_CONCURRENCY, async ({ hash, etag, metadata }) => {
      if (
        !(await bucket.put(blobKey(hash), new Uint8Array(), {
          onlyIf: { etagMatches: etag },
          customMetadata: metadata,
        }))
      )
        throw mismatch();
    });
  }

  return saved;
}

/** One bounded page. An interrupted page is safe to retry from its previous cursor. */
export async function migrateStorage(c: AppContext, actor: Actor, input: v.InferOutput<typeof migrationSchema>) {
  const { DB, ARTIFACTS: bucket } = c.env;
  if (!bucket) throw new Problem(503, 'storage-unavailable', 'Storage is not configured.');
  const paused = async () => {
    if (!(await readIntake(DB)).paused)
      throw new Problem(409, 'invalid-state', 'Pause intake before applying a storage migration.');
  };
  if (input.apply) await paused();
  const { kind, after = '', apply } = input;
  if (after && after.length !== (kind === 'archives' ? 64 : 128))
    throw new Problem(400, 'invalid-request', 'Wrong storage cursor.');
  const { archives, members, eligible, visitor } = locations(kind);
  const { assertIdle } = await inspectStorage(c.env, c.get('deps').now(), visitor);
  // Keep members of each bundle together, even when the previous page has already been applied.
  const candidates = [...(kind === 'archives' ? archives : members).keys()]
    .filter(eligible)
    .map((hash) => (kind === 'archives' ? hash : members.get(hash)!.bundle + hash))
    .filter((cursor) => cursor > after)
    .sort();
  const cursors = candidates.slice(0, kind === 'archives' ? 1 : 500);
  const page = cursors.map((cursor) => cursor.slice(-64));
  const guard = apply
    ? async () => {
        await paused();
        await assertIdle();
      }
    : undefined;
  if (apply && page.length)
    await auditStatement(c, {
      actorSub: actor.sub,
      action: 'storage.migration.start',
      targetId: kind,
      detail: { after, count: page.length },
    });
  let bytesSaved = 0;
  if (kind === 'files')
    bytesSaved = await migrateFiles(
      bucket,
      page.map((hash) => [hash, members.get(hash)!]),
      guard,
    );
  else for (const hash of page) bytesSaved += await migrateArchive(DB, bucket, hash, archives.get(hash)!, guard);
  await assertIdle();
  return {
    kind,
    dryRun: !apply,
    objects: page.length,
    bytesSaved,
    next: candidates.length > page.length ? cursors.at(-1) : null,
  };
}
