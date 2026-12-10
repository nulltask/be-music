import { describe, expect, test } from 'vite-plus/test';
import {
  BUNDLE_BYTES,
  BUNDLE_FILE_BYTES,
  BUNDLE_FILES,
  bytesInParts,
  PACK_SHARE,
  distributionPathOf,
  partRange,
  planSends,
  planUploads,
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
