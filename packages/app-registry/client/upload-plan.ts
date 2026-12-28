import { checkDistributionPath, distributionPathCollisionKey } from '@be-music/registry-schema';
import { CLAIM_MIN_BYTES } from '../src/drafts/claim-proof.ts';

/** A file the author picked, by its path inside the BMS. */
export interface PickedFile {
  path: string;
  size: number;
  /** When the file last changed (`File.lastModified`); unknown for a file the page cannot date. */
  lastModified?: number;
}

/** What the Registry already holds for a path (`GET /v0/drafts/:id/uploads`). */
export interface ExistingUpload {
  id: string;
  path: string;
  expectedSize: number;
  partCount: number;
  state: 'open' | 'completed' | 'aborted';
  createdAt: string;
  expiresAt: string;
  parts: { partNumber: number }[];
}

export type UploadStep =
  | { kind: 'skip'; path: string; sessionId: string }
  | { kind: 'resume'; path: string; sessionId: string; parts: number[] }
  | { kind: 'new'; path: string };

/**
 * What to send for each picked file (docs/registry-spec.md section 3.2): nothing for a file the Registry already has
 * at the same path and size that has not changed since it was uploaded, only the missing parts of an open upload that
 * has not expired, and a new upload for anything else. Matching by path and size is what lets an author pick the same
 * folder again after a reload; the date keeps a fix that leaves a file's length alone from being skipped. A file the
 * page cannot date is sent again, and so is one dated after its upload opened (a clock ahead of the Registry's only
 * sends more than it needs to).
 */
export function planUploads(
  files: readonly PickedFile[],
  existing: readonly ExistingUpload[],
  now: number,
): UploadStep[] {
  const byPath = new Map(
    existing.filter((upload) => upload.state !== 'aborted').map((upload) => [upload.path, upload]),
  );
  return files.map((file): UploadStep => {
    const upload = byPath.get(file.path);
    if (upload === undefined || upload.expectedSize !== file.size) return { kind: 'new', path: file.path };
    if (file.lastModified === undefined || file.lastModified > Date.parse(upload.createdAt)) {
      return { kind: 'new', path: file.path };
    }
    if (upload.state === 'completed') return { kind: 'skip', path: file.path, sessionId: upload.id };
    if (Date.parse(upload.expiresAt) <= now) return { kind: 'new', path: file.path };
    const received = new Set(upload.parts.map((part) => part.partNumber));
    const parts: number[] = [];
    for (let number = 1; number <= upload.partCount; number += 1) if (!received.has(number)) parts.push(number);
    return { kind: 'resume', path: file.path, sessionId: upload.id, parts };
  });
}

/**
 * The distribution path of a picked file: its folder-relative path for a folder pick or a drop, its name otherwise.
 * Backslashes from other systems' archives become slashes; the Registry checks the rest (`checkDistributionPath`).
 */
export function distributionPathOf(name: string, relativePath: string | undefined): string {
  const path = relativePath !== undefined && relativePath.length > 0 ? relativePath : name;
  return path.replaceAll('\\', '/');
}

/** Archives the browser cannot open; ZIP is read in the page, these are refused with a message (section 3.2). */
export const UNSUPPORTED_ARCHIVES = /\.(rar|7z|lzh|lha|tar|gz|tgz)$/i;

/** Byte ranges of the parts to send of a file of `size` bytes in parts of `partSize`. */
export function partRange(size: number, partSize: number, partNumber: number): { start: number; end: number } {
  const start = (partNumber - 1) * partSize;
  return { start, end: Math.min(size, start + partSize) };
}

/** How many bytes the given parts of a file hold, for the progress of a resumed upload. */
export function bytesInParts(size: number, partSize: number, parts: readonly number[]): number {
  return parts.reduce((sum, number) => {
    const { start, end } = partRange(size, partSize, number);
    return sum + end - start;
  }, 0);
}

/** How far one file is: the bytes sent, and for a file that goes in a bundle the bytes read into it. */
export interface FileBytes {
  size: number;
  sent: number;
  /** Only for a file that is sent in a bundle: the bytes read into the bundle so far. */
  packed?: number;
}

/** The share of a bundled file's progress that reading it into the bundle makes up; sending it is the rest. */
export const PACK_SHARE = 0.2;

/**
 * The upload's progress bar: the files' bytes, each counted by how much of it was sent. A bundled file is read into
 * its bundle before anything of it is sent, so reading it already moves the bar by `PACK_SHARE` of its bytes.
 */
export function uploadProgress(files: readonly FileBytes[]): { value: number; max: number } {
  let value = 0;
  let max = 0;
  for (const file of files) {
    max += file.size;
    value += file.packed === undefined ? file.sent : PACK_SHARE * file.packed + (1 - PACK_SHARE) * file.sent;
  }
  return { value: Math.min(value, max), max };
}

/** A file at most this long goes in a bundle; a longer one is sent on its own, in parts. */
export const BUNDLE_FILE_BYTES = 4 * 1024 * 1024;
/**
 * The files' bytes and count in one bundle. The Registry takes up to 500 files (`UPLOAD_BUNDLE_LIMITS`), but a Worker
 * writes only six of them to R2 at a time, so smaller bundles sent side by side finish sooner.
 */
export const BUNDLE_BYTES = 16 * 1024 * 1024;
export const BUNDLE_FILES = 64;

/**
 * How to send the files that need sending, by their index in `steps`: small files to upload anew in bundles of at most
 * `BUNDLE_BYTES` and `BUNDLE_FILES` (one request each), everything else on its own. A file that is already there is in
 * neither; a partly sent file resumes on its own. With `only`, just the files of those indices are planned.
 */
export function planSends(
  steps: readonly UploadStep[],
  sizes: readonly number[],
  only?: ReadonlySet<number>,
): { bundles: number[][]; singles: number[] } {
  const bundles: number[][] = [];
  const singles: number[] = [];
  let bundle: number[] = [];
  let bytes = 0;
  steps.forEach((step, index) => {
    if (step.kind === 'skip' || only?.has(index) === false) return;
    const size = sizes[index]!;
    if (step.kind === 'resume' || size > BUNDLE_FILE_BYTES) {
      singles.push(index);
      return;
    }
    if (bundle.length === BUNDLE_FILES || bytes + size > BUNDLE_BYTES) {
      bundles.push(bundle);
      bundle = [];
      bytes = 0;
    }
    bundle.push(index);
    bytes += size;
  });
  if (bundle.length > 0) bundles.push(bundle);
  return { bundles, singles };
}

/**
 * The files to claim before anything of them is sent (docs/registry-spec.md section 5.1), by their index in `steps`:
 * each new file long enough to be worth it, the largest first, since a large file the Registry holds already saves
 * the most. A partly sent file goes on as it is.
 */
export function planClaims(steps: readonly UploadStep[], sizes: readonly number[]): number[] {
  const indices: number[] = [];
  steps.forEach((step, index) => {
    if (step.kind === 'new' && sizes[index]! >= CLAIM_MIN_BYTES) indices.push(index);
  });
  return indices.sort((a, b) => sizes[b]! - sizes[a]! || a - b);
}

/** A hashed file waiting to be claimed. */
export interface ClaimCandidate {
  path: string;
  size: number;
}

/**
 * What one claim request holds, within the Registry's own limits (`UPLOAD_CLAIM_LIMITS`, and the JSON body the API
 * reads, with room to spare): the files, the bytes of their JSON, and the bytes the files declare together.
 */
export const CLAIM_BATCH = {
  files: 200,
  bodyBytes: 48 * 1024,
  checkedBytes: 512 * 1024 * 1024,
} as const;

/** The JSON of one claimed file besides its path: two digests, the size and the keys. */
const CLAIM_ENTRY_BYTES = 192;

/**
 * How many of the waiting files, from the first, to claim now: a batch that is full, or with `final` (no more files
 * are being hashed) whatever waits. 0 while a batch can still grow. A file alone always makes a batch, whatever its
 * size.
 */
export function claimBatchLength(waiting: readonly ClaimCandidate[], final: boolean): number {
  let body = 0;
  let checked = 0;
  for (let count = 0; count < waiting.length; count += 1) {
    const { path, size } = waiting[count]!;
    body += CLAIM_ENTRY_BYTES + new TextEncoder().encode(JSON.stringify(path)).length;
    checked += size;
    const over = count === CLAIM_BATCH.files || body > CLAIM_BATCH.bodyBytes || checked > CLAIM_BATCH.checkedBytes;
    if (over && count > 0) return count;
  }
  return final || waiting.length === CLAIM_BATCH.files ? waiting.length : 0;
}

/** Normalize within one registration, after folder grouping. A ZIP keyed by path would silently overwrite duplicates. */
export function prepareUploadPaths<T extends { path: string }>(files: readonly T[]) {
  const seen = new Map<string, string>();
  const entries: T[] = [];
  for (const file of files) {
    const path = file.path.normalize('NFC');
    const problem = checkDistributionPath(path);
    if (problem) return { kind: 'invalid', path, problem } as const;
    const key = distributionPathCollisionKey(path);
    const previous = seen.get(key);
    if (previous !== undefined) return { kind: 'collision', path: file.path, previous } as const;
    seen.set(key, file.path);
    entries.push(path === file.path ? file : { ...file, path });
  }
  return { kind: 'ready', entries } as const;
}
