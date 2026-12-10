import type { BlobDescriptor } from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import type { ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, R2_CONCURRENCY, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { blobURL } from './manifest.ts';
import {
  crc32Update,
  ORIGINAL_ARCHIVE_MEDIA_TYPE,
  originalArchiveChunks,
  originalArchiveSize,
  type ArchiveEntryWithCRC,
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

/** Every piece of an async iterable, joined; for a runtime without the streaming primitives (tests). */
async function joined(chunks: AsyncIterable<Uint8Array>, size: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for await (const piece of chunks) {
    bytes.set(piece, offset);
    offset += piece.length;
  }
  return bytes;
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
}

/** Files up to this size are read ahead whole while the archive takes the ones before them. */
export const ARCHIVE_READ_AHEAD_FILE_BYTES = 1024 * 1024;

/**
 * A reader of `files` in their order that keeps the next `window` small files in flight, so a BMS of many small
 * files is read `window` at a time instead of one after another. Larger files are streamed when their turn comes, so
 * at most `window` small files wait in memory. A small file `stored` has in memory or in a bundle comes from there,
 * without a request of its own.
 */
function readingAhead(
  files: readonly ArchiveSourceFile[],
  blobOf: (sha256: string) => Promise<R2ObjectBody>,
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
        stored?.small(file.sha256, file.size) ??
        blobOf(file.sha256).then(async (object) => new Uint8Array(await object.arrayBuffer()));
      // Awaited when its turn comes; a failure before then must not go unhandled.
      bytes.catch(() => undefined);
      pending.set(next, bytes);
    }
  };
  return async function* (index) {
    fill(index);
    const bytes = pending.get(index);
    if (bytes === undefined) {
      yield* piecesOf((await blobOf(files[index]!.sha256)).body);
      return;
    }
    pending.delete(index);
    yield await bytes;
  };
}

/**
 * Makes the ZIP of `files` from their blobs in `bucket` and stores it as a blob (docs/registry-spec.md section 4.4):
 * one read for each file's CRC-32 (none for a file `crc32s` gives, which the preparation computed as it stored the
 * file), one for the archive's SHA-256, and one to store it under that SHA-256 (none when the same archive is stored
 * already). Each read keeps the next small files in flight, and takes a small file from `stored` when it has it.
 * `onStep` is called before each file of each read, with how many of all those steps came before.
 */
export async function buildOriginalArchive(
  bucket: R2Bucket,
  blobKey: (sha256: string) => string,
  sourceFiles: readonly ArchiveSourceFile[],
  onStep: (done: number, total: number) => Promise<void> = async () => undefined,
  crc32s: ReadonlyMap<string, number> = new Map(),
  stored?: Pick<StoredBlobReader, 'small'>,
): Promise<BlobDescriptor> {
  const files = [...sourceFiles].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const blobOf = async (sha256: string) => {
    const object = await bucket.get(blobKey(sha256));
    if (object === null) throw new Error(`The blob ${sha256} is missing.`);
    return object;
  };
  // One read for each content not given, however many paths it has.
  const unknown = [
    ...new Map(files.filter((file) => !crc32s.has(file.sha256)).map((file) => [file.sha256, file])).values(),
  ];
  const total = unknown.length + files.length * 2;
  const crcs = new Map(crc32s);
  const readUnknown = readingAhead(unknown, blobOf, R2_CONCURRENCY, stored);
  for (const [index, file] of unknown.entries()) {
    await onStep(index, total);
    let crc = 0;
    for await (const piece of readUnknown(index)) crc = crc32Update(crc, piece);
    crcs.set(file.sha256, crc);
  }
  const entries: (ArchiveEntryWithCRC & { index: number })[] = files.map((file, index) => ({
    path: file.path,
    size: file.size,
    crc32: crcs.get(file.sha256)!,
    index,
  }));
  const size = originalArchiveSize(entries);
  const chunks = (pass: number) => {
    const read = readingAhead(files, blobOf, R2_CONCURRENCY, stored);
    return originalArchiveChunks(
      entries,
      (entry) => read((entry as (typeof entries)[number]).index),
      (index) => onStep(unknown.length + files.length * pass + index, total),
    );
  };
  const DigestStream = (crypto as { DigestStream?: DigestStreamConstructor }).DigestStream;
  let sha256: string;
  if (DigestStream === undefined) {
    sha256 = await sha256HexAsync(await joined(chunks(0), size));
  } else {
    const digest = new DigestStream('SHA-256');
    await streamOf(chunks(0)[Symbol.asyncIterator]()).pipeTo(digest);
    sha256 = hex(await digest.digest);
  }
  if ((await bucket.head(blobKey(sha256))) === null) {
    const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
    let body: ReadableStream<Uint8Array> | Uint8Array;
    if (FixedLengthStream === undefined) {
      body = await joined(chunks(1), size);
    } else {
      const fixed = new FixedLengthStream(size);
      void streamOf(chunks(1)[Symbol.asyncIterator]())
        .pipeTo(fixed.writable)
        .catch(() => undefined);
      body = fixed.readable;
    }
    await bucket.put(blobKey(sha256), body, { sha256, httpMetadata: { contentType: ORIGINAL_ARCHIVE_MEDIA_TYPE } });
  }
  return { sha256, size, mediaType: ORIGINAL_ARCHIVE_MEDIA_TYPE, url: blobURL(sha256) };
}

/**
 * The ZIP of a draft's original files, from the blobs the preparation stored, as the job's `archive` stage. `crc32s`
 * holds the CRC-32 of the files the preparation computed as it stored them, by SHA-256.
 */
export async function storeOriginalArchive(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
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
