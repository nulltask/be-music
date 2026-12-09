import type { BlobDescriptor } from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import type { ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { blobURL } from './manifest.ts';
import {
  crc32Update,
  ORIGINAL_ARCHIVE_MEDIA_TYPE,
  originalArchiveChunks,
  originalArchiveSize,
  type ArchiveEntryWithCRC,
} from './original-archive.ts';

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

const hex = (digest: ArrayBuffer) =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** A file of the archive, stored as a blob under its SHA-256. */
export interface ArchiveSourceFile {
  path: string;
  size: number;
  sha256: string;
}

/**
 * Makes the ZIP of `files` from their blobs in `bucket` and stores it as a blob (docs/registry-spec.md section 4.4):
 * one read for each file's CRC-32, one for the archive's SHA-256, and one to store it under that SHA-256 (none when
 * the same archive is stored already). `onStep` is called before each file of each read, with how many of
 * `3 × files` came before. Returns the archive's descriptor, its URL relative to a Release's manifest.
 */
export async function buildOriginalArchive(
  bucket: R2Bucket,
  blobKey: (sha256: string) => string,
  sourceFiles: readonly ArchiveSourceFile[],
  onStep: (done: number, total: number) => Promise<void> = async () => undefined,
): Promise<BlobDescriptor> {
  const files = [...sourceFiles].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const total = files.length * 3;
  const blobOf = async (sha256: string) => {
    const object = await bucket.get(blobKey(sha256));
    if (object === null) throw new Error(`The blob ${sha256} is missing.`);
    return object;
  };
  const entries: (ArchiveEntryWithCRC & { sha256: string })[] = [];
  for (const [index, file] of files.entries()) {
    await onStep(index, total);
    let crc = 0;
    for await (const piece of piecesOf((await blobOf(file.sha256)).body)) crc = crc32Update(crc, piece);
    entries.push({ path: file.path, size: file.size, crc32: crc, sha256: file.sha256 });
  }
  const size = originalArchiveSize(entries);
  const chunks = (pass: number) =>
    originalArchiveChunks(
      entries,
      async function* (entry) {
        yield* piecesOf((await blobOf((entry as (typeof entries)[number]).sha256)).body);
      },
      (index) => onStep(files.length * pass + index, total),
    );
  const DigestStream = (crypto as { DigestStream?: DigestStreamConstructor }).DigestStream;
  let sha256: string;
  if (DigestStream === undefined) {
    sha256 = await sha256HexAsync(await joined(chunks(1), size));
  } else {
    const digest = new DigestStream('SHA-256');
    await streamOf(chunks(1)[Symbol.asyncIterator]()).pipeTo(digest);
    sha256 = hex(await digest.digest);
  }
  if ((await bucket.head(blobKey(sha256))) === null) {
    const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
    let body: ReadableStream<Uint8Array> | Uint8Array;
    if (FixedLengthStream === undefined) {
      body = await joined(chunks(2), size);
    } else {
      const fixed = new FixedLengthStream(size);
      void streamOf(chunks(2)[Symbol.asyncIterator]())
        .pipeTo(fixed.writable)
        .catch(() => undefined);
      body = fixed.readable;
    }
    await bucket.put(blobKey(sha256), body, { sha256, httpMetadata: { contentType: ORIGINAL_ARCHIVE_MEDIA_TYPE } });
  }
  return { sha256, size, mediaType: ORIGINAL_ARCHIVE_MEDIA_TYPE, url: blobURL(sha256) };
}

/** The ZIP of a draft's original files, from the blobs the preparation stored, as the job's `archive` stage. */
export async function storeOriginalArchive(
  runner: JobRunner,
  job: ClaimedJob,
  input: { report: ScanReport; blobKey: (sha256: string) => string; progress: ProgressReporter },
): Promise<BlobDescriptor> {
  const { ARTIFACTS } = runner.env;
  if (ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const keepLease = leaseKeeper(runner, job);
  return buildOriginalArchive(ARTIFACTS, input.blobKey, input.report.files, async (done, total) => {
    await keepLease();
    await input.progress('archive', done, total);
  });
}
