import { readBlob, type BlobBody } from '../storage/blob-read.ts';
import type { BlobDescriptor } from '@be-music/registry-schema';
import { createSHA256 } from '@be-music/shared-utils/hash';
import type { ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, R2_CONCURRENCY, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { isModifiedAt } from '../drafts/modified-time.ts';
import { archiveIndexKey } from '../storage/blob-key.ts';
import { blobURL } from './manifest.ts';
import {
  crc32Update,
  ORIGINAL_ARCHIVE_MEDIA_TYPE,
  originalArchiveChunks,
  originalArchiveParts,
  originalArchiveSize,
  type ArchiveEntryWithCRC,
  type ArchivePart,
} from './original-archive.ts';
import type { StoredBlobReader } from './stored-blobs.ts';

interface FixedLengthStreamConstructor {
  new (length: number): { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
}

type DigestStreamConstructor = new (algorithm: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };

/** The pieces of a ReadableStream. */
async function* piecesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

/** A ReadableStream of an async iterable's pieces. */
function streamOf(chunks: AsyncIterator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await chunks.return?.(undefined);
    },
  });
}

/** Stream both reconstructed and legacy ZIPs without buffering the complete archive. */
export async function archiveDigest(stream: ReadableStream<Uint8Array>) {
  const DigestStream = (crypto as { DigestStream?: DigestStreamConstructor }).DigestStream;
  if (DigestStream !== undefined) {
    const digest = new DigestStream('SHA-256');
    await stream.pipeTo(digest);
    return hex(await digest.digest);
  }
  const hash = createSHA256();
  for await (const piece of piecesOf(stream)) hash.update(piece);
  return hash.digestHex();
}

/** The CRC-32 of a stream's bytes. */
export async function crc32OfStream(stream: ReadableStream<Uint8Array>): Promise<number> {
  let crc = 0;
  for await (const piece of piecesOf(stream)) crc = crc32Update(crc, piece);
  return crc;
}

const hex = (digest: ArrayBuffer) =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** A file of the archive, stored as a blob under its SHA-256. */
export interface ArchiveSourceFile {
  path: string;
  size: number;
  sha256: string;
  /** When the file last changed (`ModifiedAt`), where its upload recorded it. */
  modifiedAt?: string;
}

/** Files up to this size are read ahead whole while the archive takes the ones before them. */
export const ARCHIVE_READ_AHEAD_FILE_BYTES = 1024 * 1024;

/** A blob to read, whole or the stretch `range` gives; `size` is how many bytes that is. */
interface BlobRead {
  sha256: string;
  size: number;
  range?: { offset: number; length: number };
}

/**
 * A reader of `files` in their order that keeps the next `window` small files in flight, so a BMS of many small
 * files is read `window` at a time instead of one after another. Larger files are streamed when their turn comes, so
 * at most `window` small files wait in memory. A small file `stored` has in memory or in a bundle comes from there,
 * without a request of its own.
 */
function readingAhead(
  files: readonly BlobRead[],
  blobOf: (file: BlobRead) => Promise<BlobBody>,
  window: number,
  stored?: Pick<StoredBlobReader, 'small'>,
): (index: number) => AsyncIterable<Uint8Array> {
  const pending = new Map<number, Promise<Uint8Array>>();
  let next = 0;
  const fill = (from: number) => {
    next = Math.max(next, from);
    for (; next < files.length && next < from + window; next += 1) {
      const file = files[next]!;
      if (file.size > ARCHIVE_READ_AHEAD_FILE_BYTES) continue;
      const bytes =
        (file.range === undefined ? stored?.small(file.sha256, file.size) : undefined) ??
        blobOf(file).then(async (object) => new Uint8Array(await object.arrayBuffer()));
      // Awaited when its turn comes; a failure before then must not go unhandled.
      bytes.catch(() => undefined);
      pending.set(next, bytes);
    }
  };
  return async function* (index) {
    fill(index);
    const bytes = pending.get(index);
    if (bytes === undefined) {
      yield* piecesOf((await blobOf(files[index]!)).body);
      return;
    }
    pending.delete(index);
    yield await bytes;
  };
}

/** A file of a served ZIP: where it is in the ZIP, the blob that holds its bytes and their CRC-32. */
export interface ArchiveIndexEntry extends ArchiveEntryWithCRC {
  sha256: string;
}

/** The shape of a ZIP's index (docs/versioning.md). It follows from the ZIP's files, so another version is written anew. */
export const ARCHIVE_INDEX_VERSION = 0;

/**
 * What the Registry keeps of a ZIP instead of the ZIP: its files in the order it holds them. The ZIP's layout follows
 * from this alone (`originalArchiveParts`), so any byte range of it is served from the files' blobs.
 */
export interface ArchiveIndex {
  version: typeof ARCHIVE_INDEX_VERSION;
  entries: ArchiveIndexEntry[];
}

/** The index of the ZIP with this SHA-256, or null when the Registry keeps none this version can read. */
export async function readArchiveIndex(bucket: R2Bucket, sha256: string): Promise<ArchiveIndex | null> {
  const object = await bucket.get(archiveIndexKey(sha256));
  if (object === null) return null;
  const index = await object.json<ArchiveIndex>().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  if (index?.version !== ARCHIVE_INDEX_VERSION || !Array.isArray(index.entries) || index.entries.length > 65535)
    return null;
  for (const entry of index.entries) {
    if (
      typeof entry?.path !== 'string' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0 ||
      !Number.isInteger(entry.crc32) ||
      entry.crc32 < 0 ||
      entry.crc32 > 0xffffffff ||
      typeof entry.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(entry.sha256) ||
      (entry.modifiedAt !== undefined && (typeof entry.modifiedAt !== 'string' || !isModifiedAt(entry.modifiedAt)))
    )
      return null;
  }
  return index;
}

/** The length of the ZIP an index describes. */
export const archiveSizeOf = (index: ArchiveIndex): number => originalArchiveSize(index.entries);

/**
 * The bytes of the ZIP an index describes, or of one byte range of it, read from the files' blobs as the stream is
 * read: small files `R2_CONCURRENCY` at a time, a large one as a stream of its own. A blob that is missing fails the
 * stream.
 */
export function archiveStream(
  bucket: R2Bucket,
  blobKey: (sha256: string) => string,
  index: ArchiveIndex,
  range?: { offset: number; length: number },
): ReadableStream<Uint8Array> {
  const parts = [...originalArchiveParts(index.entries, range)];
  const length = parts.reduce((sum, part) => sum + ('bytes' in part ? part.bytes.length : part.length), 0);
  return fixedLengthStream(archivePartChunks(bucket, blobKey, index.entries, parts), length);
}

/** A stream of `chunks`, `length` bytes in all, which a response sends with that `Content-Length`. */
export function fixedLengthStream(chunks: AsyncIterator<Uint8Array>, length: number): ReadableStream<Uint8Array> {
  const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  if (FixedLengthStream === undefined) return streamOf(chunks);
  const fixed = new FixedLengthStream(length);
  void streamOf(chunks)
    .pipeTo(fixed.writable)
    .catch(() => undefined);
  return fixed.readable;
}

/** The bytes of `parts` of an archive of `entries`, its files read from their blobs as {@link archiveStream} says. */
export async function* archivePartChunks(
  bucket: R2Bucket,
  blobKey: (sha256: string) => string,
  entries: readonly ArchiveIndexEntry[],
  parts: readonly ArchivePart[],
): AsyncGenerator<Uint8Array> {
  const reads: BlobRead[] = [];
  const readOf = new Map<number, number>();
  for (const [at, part] of parts.entries()) {
    if ('bytes' in part || part.length === 0) continue;
    const entry = entries[part.entry]!;
    readOf.set(at, reads.length);
    reads.push({
      sha256: entry.sha256,
      size: part.length,
      ...(part.offset === 0 && part.length === entry.size
        ? {}
        : { range: { offset: part.offset, length: part.length } }),
    });
  }
  const read = readingAhead(
    reads,
    async (file) => {
      const object = await readBlob(bucket, blobKey(file.sha256), file.range);
      if (object === null) throw new Error(`The blob ${file.sha256} is missing.`);
      return object;
    },
    R2_CONCURRENCY,
  );
  for (const [at, part] of parts.entries()) {
    if ('bytes' in part) yield part.bytes;
    // An empty file has no bytes to ask R2 for.
    else if (part.length > 0) yield* read(readOf.get(at)!);
  }
}

/**
 * Describes the ZIP of `files` from their blobs in `bucket` without storing it (docs/registry-spec.md section 4.4):
 * one read for each file's CRC-32 (none for a file `crc32s` gives, which the preparation computed as it stored the
 * file) and one for the ZIP's SHA-256, returning the index for the caller to store.
 * The ZIP itself is made of the files' blobs when it is downloaded (`archiveStream`). Each read keeps the
 * next small files in flight, and takes a small file from `stored` when it has it. `onStep` is called before each
 * file of each read, with how many of all those steps came before.
 */
export async function describeArchive(
  bucket: R2Bucket,
  blobKey: (sha256: string) => string,
  sourceFiles: readonly ArchiveSourceFile[],
  onStep: (done: number, total: number) => Promise<void> = async () => undefined,
  crc32s: ReadonlyMap<string, number> = new Map(),
  stored?: Pick<StoredBlobReader, 'small'>,
) {
  const files = [...sourceFiles].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const blobOf = async (file: BlobRead) => {
    const object = await readBlob(bucket, blobKey(file.sha256));
    if (object === null) throw new Error(`The blob ${file.sha256} is missing.`);
    return object;
  };
  // One read for each content not given, however many paths it has.
  const unknown = [
    ...new Map(files.filter((file) => !crc32s.has(file.sha256)).map((file) => [file.sha256, file])).values(),
  ];
  const total = unknown.length + files.length;
  const crcs = new Map(crc32s);
  const readUnknown = readingAhead(unknown, blobOf, R2_CONCURRENCY, stored);
  for (const [index, file] of unknown.entries()) {
    await onStep(index, total);
    let crc = 0;
    for await (const piece of readUnknown(index)) crc = crc32Update(crc, piece);
    crcs.set(file.sha256, crc);
  }
  const entries: ArchiveIndexEntry[] = files.map((file) => ({
    path: file.path,
    size: file.size,
    sha256: file.sha256,
    crc32: crcs.get(file.sha256)!,
    ...(file.modifiedAt === undefined || !isModifiedAt(file.modifiedAt) ? {} : { modifiedAt: file.modifiedAt }),
  }));
  const size = originalArchiveSize(entries);
  const indexOf = new Map(entries.map((entry, index) => [entry, index]));
  const read = readingAhead(files, blobOf, R2_CONCURRENCY, stored);
  const chunks = originalArchiveChunks(
    entries,
    (entry) => read(indexOf.get(entry as ArchiveIndexEntry)!),
    (index) => onStep(unknown.length + index, total),
  );
  const sha256 = await archiveDigest(streamOf(chunks[Symbol.asyncIterator]()));
  const index: ArchiveIndex = { version: ARCHIVE_INDEX_VERSION, entries };
  return { sha256, size, index };
}

export async function buildOriginalArchive(...args: Parameters<typeof describeArchive>): Promise<BlobDescriptor> {
  const [bucket] = args;
  const { sha256, size, index } = await describeArchive(...args);
  // An index of another version is replaced: the ZIP's SHA-256 names it, so both describe the same bytes.
  if ((await readArchiveIndex(bucket, sha256)) === null) {
    await bucket.put(archiveIndexKey(sha256), JSON.stringify(index), {
      httpMetadata: { contentType: 'application/json' },
    });
  }
  return { sha256, size, mediaType: ORIGINAL_ARCHIVE_MEDIA_TYPE, url: blobURL(sha256) };
}

/**
 * The ZIP of a draft's original files, described from the blobs the preparation stored, as the job's `archive` stage.
 * `crc32s` holds the CRC-32 of the files the preparation computed as it stored them, by SHA-256.
 */
export async function storeOriginalArchive(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: { files: readonly ArchiveSourceFile[] };
    blobKey: (sha256: string) => string;
    progress: ProgressReporter;
    crc32s?: ReadonlyMap<string, number>;
    stored?: Pick<StoredBlobReader, 'small'>;
  },
): Promise<BlobDescriptor> {
  const { ARTIFACTS } = runner.env;
  if (ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const keepLease = leaseKeeper(runner, job);
  return buildOriginalArchive(
    ARTIFACTS,
    input.blobKey,
    input.report.files,
    async (done, total) => {
      await keepLease();
      await input.progress('archive', done, total);
    },
    input.crc32s,
    input.stored,
  );
}
