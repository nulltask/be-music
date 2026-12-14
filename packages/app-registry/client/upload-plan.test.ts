import { describe, expect, test } from 'vite-plus/test';
import {
  BUNDLE_BYTES,
  BUNDLE_FILE_BYTES,
  BUNDLE_FILES,
  bytesInParts,
  CLAIM_BATCH,
  claimBatchLength,
  PACK_SHARE,
  planClaims,
  distributionPathOf,
  partRange,
  planSends,
  planUploads,
  prepareUploadPaths,
  type ExistingUpload,
  type UploadStep,
  uploadProgress,
} from './upload-plan.ts';

const NOW = Date.UTC(2026, 11, 7);
const later = new Date(NOW + 60_000).toISOString();
const OPENED = NOW - 60_000;
/** Last changed before its upload opened. */
const DATED = OPENED - 1;

const upload = (overrides: Partial<ExistingUpload>): ExistingUpload => ({
  id: 'session',
  path: 'a.bms',
  expectedSize: 10,
  partCount: 3,
  state: 'open',
  createdAt: new Date(OPENED).toISOString(),
  expiresAt: later,
  parts: [],
  ...overrides,
});

describe('planUploads', () => {
  test('skips a completed file of the same size and sends the rest of an open one', () => {
    expect(
      planUploads(
        [
          { path: 'a.bms', size: 10, lastModified: DATED },
          { path: 'b.wav', size: 10, lastModified: DATED },
        ],
        [upload({ id: 'done', state: 'completed' }), upload({ id: 'open', path: 'b.wav', parts: [{ partNumber: 2 }] })],
        NOW,
      ),
    ).toEqual([
      { kind: 'skip', path: 'a.bms', sessionId: 'done' },
      { kind: 'resume', path: 'b.wav', sessionId: 'open', parts: [1, 3] },
    ]);
  });

  test('starts again for a changed size, an expired upload, an aborted one or a new path', () => {
    expect(
      planUploads(
        [
          { path: 'a.bms', size: 11, lastModified: DATED },
          { path: 'b.wav', size: 10, lastModified: DATED },
          { path: 'c.wav', size: 10, lastModified: DATED },
          { path: 'd.wav', size: 10, lastModified: DATED },
        ],
        [
          upload({ path: 'a.bms', state: 'completed' }),
          upload({ path: 'b.wav', expiresAt: new Date(NOW).toISOString() }),
          upload({ path: 'c.wav', state: 'aborted' }),
        ],
        NOW,
      ).map((step) => step.kind),
    ).toEqual(['new', 'new', 'new', 'new']);
  });

  test('sends again a file of the same size that changed after its upload, or that the page cannot date', () => {
    expect(
      planUploads(
        [
          { path: 'a.bms', size: 10, lastModified: OPENED + 1 },
          { path: 'b.wav', size: 10 },
          { path: 'c.wav', size: 10, lastModified: OPENED },
        ],
        [
          upload({ path: 'a.bms', state: 'completed' }),
          upload({ path: 'b.wav', state: 'completed' }),
          upload({ path: 'c.wav', state: 'completed' }),
        ],
        NOW,
      ).map((step) => step.kind),
    ).toEqual(['new', 'new', 'skip']);
  });
});

describe('distributionPathOf', () => {
  test('keeps the folder-relative path and turns backslashes into slashes', () => {
    expect(distributionPathOf('a.bms', 'song/a.bms')).toBe('song/a.bms');
    expect(distributionPathOf('a.bms', '')).toBe('a.bms');
    expect(distributionPathOf('x', 'song\\sub\\x')).toBe('song/sub/x');
  });
});

describe('partRange', () => {
  test('cuts the last part short', () => {
    expect(partRange(25, 10, 1)).toEqual({ start: 0, end: 10 });
    expect(partRange(25, 10, 3)).toEqual({ start: 20, end: 25 });
    expect(partRange(0, 10, 1)).toEqual({ start: 0, end: 0 });
  });
});

describe('bytesInParts', () => {
  test('adds the parts up, the last one short', () => {
    expect(bytesInParts(25, 10, [1, 3])).toBe(15);
    expect(bytesInParts(25, 10, [])).toBe(0);
  });
});

describe('planSends', () => {
  const fresh = (count: number): UploadStep[] =>
    Array.from({ length: count }, (_, index) => ({ kind: 'new', path: `k${index}.ogg` }));

  test('bundles small new files and sends large and partly sent files alone', () => {
    const steps: UploadStep[] = [
      { kind: 'new', path: 'a.ogg' },
      { kind: 'skip', path: 'b.ogg', sessionId: 'b' },
      { kind: 'new', path: 'movie.mpg' },
      { kind: 'resume', path: 'c.ogg', sessionId: 'c', parts: [1] },
      { kind: 'new', path: 'd.ogg' },
    ];
    expect(planSends(steps, [10, 10, BUNDLE_FILE_BYTES + 1, 10, BUNDLE_FILE_BYTES])).toEqual({
      bundles: [[0, 4]],
      singles: [2, 3],
    });
  });

  test('starts a new bundle at the byte and file limits', () => {
    const quarter = BUNDLE_BYTES / 4;
    expect(planSends(fresh(5), [quarter, quarter, quarter, quarter, 1]).bundles).toEqual([[0, 1, 2, 3], [4]]);
    const many = planSends(fresh(BUNDLE_FILES + 1), Array(BUNDLE_FILES + 1).fill(1)).bundles;
    expect(many.map((bundle) => bundle.length)).toEqual([BUNDLE_FILES, 1]);
    expect(planSends([], [])).toEqual({ bundles: [], singles: [] });
  });
});

describe('planClaims', () => {
  test('claims the new files worth a request, the largest first, and leaves the rest as they are', () => {
    const steps: UploadStep[] = [
      { kind: 'new', path: 'small.wav' },
      { kind: 'new', path: 'tiny.txt' },
      { kind: 'skip', path: 'there.wav', sessionId: 's' },
      { kind: 'new', path: 'movie.mpg' },
      { kind: 'resume', path: 'half.mpg', sessionId: 'r', parts: [2] },
      { kind: 'new', path: 'same.wav' },
    ];
    expect(planClaims(steps, [5000, 10, 9000, 80_000, 70_000, 5000])).toEqual([3, 0, 5]);
    expect(planClaims([], [])).toEqual([]);
  });

  test('plans the sends of only the files named', () => {
    const steps: UploadStep[] = [
      { kind: 'new', path: 'a.ogg' },
      { kind: 'new', path: 'b.ogg' },
      { kind: 'new', path: 'movie.mpg' },
      { kind: 'new', path: 'c.ogg' },
    ];
    const sizes = [10, 10, BUNDLE_FILE_BYTES + 1, 10];
    expect(planSends(steps, sizes, new Set([1, 2]))).toEqual({ bundles: [[1]], singles: [2] });
    expect(planSends(steps, sizes, new Set())).toEqual({ bundles: [], singles: [] });
  });
});

describe('claimBatchLength', () => {
  const files = (count: number, size = 1000, name = 'k') =>
    Array.from({ length: count }, (_, index) => ({ path: `${name}${index}.wav`, size }));

  test('waits for more files until a batch is full, and takes what is left at the end', () => {
    expect(claimBatchLength([], false)).toBe(0);
    expect(claimBatchLength([], true)).toBe(0);
    expect(claimBatchLength(files(3), false)).toBe(0);
    expect(claimBatchLength(files(3), true)).toBe(3);
    expect(claimBatchLength(files(CLAIM_BATCH.files), false)).toBe(CLAIM_BATCH.files);
    expect(claimBatchLength(files(CLAIM_BATCH.files + 5), true)).toBe(CLAIM_BATCH.files);
  });

  test('ends a batch at the bytes its files declare and at the bytes of its JSON', () => {
    const half = CLAIM_BATCH.checkedBytes / 2;
    expect(claimBatchLength(files(3, half), false)).toBe(2);
    expect(claimBatchLength(files(2, half), false)).toBe(0);
    // A file over the limit alone still makes a batch.
    expect(claimBatchLength(files(2, CLAIM_BATCH.checkedBytes + 1), false)).toBe(1);
    const long = files(CLAIM_BATCH.files, 1000, 'あ'.repeat(200));
    const fitting = claimBatchLength(long, false);
    expect(fitting).toBeGreaterThan(0);
    expect(fitting).toBeLessThan(CLAIM_BATCH.files);
    const body = JSON.stringify({
      files: long.slice(0, fitting).map((file) => ({ ...file, sha256: 'a'.repeat(64), proof: 'b'.repeat(64) })),
    });
    expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(64 * 1024);
  });
});

describe('uploadProgress', () => {
  test('counts a file sent on its own by the bytes sent', () => {
    expect(
      uploadProgress([
        { size: 100, sent: 40 },
        { size: 50, sent: 50 },
      ]),
    ).toEqual({ value: 90, max: 150 });
  });

  test('moves for a bundled file while it is read into its bundle, before anything is sent', () => {
    expect(uploadProgress([{ size: 100, sent: 0, packed: 50 }])).toEqual({ value: 50 * PACK_SHARE, max: 100 });
    expect(uploadProgress([{ size: 100, sent: 0, packed: 100 }])).toEqual({ value: 100 * PACK_SHARE, max: 100 });
  });

  test('is full once a bundled file is sent, and empty for no files', () => {
    expect(uploadProgress([{ size: 100, sent: 100, packed: 100 }])).toEqual({ value: 100, max: 100 });
    expect(uploadProgress([])).toEqual({ value: 0, max: 0 });
  });
});

describe('prepareUploadPaths', () => {
  test('composes macOS filenames and folder names without touching file contents or dates', () => {
    const file = new Blob(['readme']);
    const original = { path: '差分用/りと\u3099み.txt', file, lastModified: 42 };
    const result = prepareUploadPaths([original, { ...original, path: 'ト\u3099ラム/a.wav' }]);
    expect(result.kind).toBe('ready');
    if (result.kind !== 'ready') throw new Error(result.kind);
    expect(result.entries.map((entry) => entry.path)).toEqual(['差分用/りどみ.txt', 'ドラム/a.wav']);
    expect(result.entries[0]?.file).toBe(file);
    expect(result.entries[0]?.lastModified).toBe(42);
    expect(original.path).toBe('差分用/りと\u3099み.txt');
  });
  test('refuses equivalent names before bundling and leaves invalid paths blocked', () => {
    for (const path of ['りどみ.txt', 'りと\u3099み.txt', 'りどみ.TXT']) {
      expect(prepareUploadPaths([{ path: 'りどみ.txt' }, { path }])).toEqual({
        kind: 'collision',
        path,
        previous: 'りどみ.txt',
      });
    }
    expect(prepareUploadPaths([{ path: '../a.bms' }])).toEqual({
      kind: 'invalid',
      path: '../a.bms',
      problem: 'dot-segment',
    });
  });
});
