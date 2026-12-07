import { describe, expect, test } from 'vite-plus/test';
import { bytesInParts, packagePathOf, partRange, planUploads, type ExistingUpload } from './upload-plan.ts';

const NOW = Date.UTC(2026, 11, 7);
const later = new Date(NOW + 60_000).toISOString();

const upload = (overrides: Partial<ExistingUpload>): ExistingUpload => ({
  id: 'session',
  path: 'a.bms',
  expectedSize: 10,
  partCount: 3,
  state: 'open',
  expiresAt: later,
  parts: [],
  ...overrides,
});

describe('planUploads', () => {
  test('skips a completed file of the same size and sends the rest of an open one', () => {
    expect(
      planUploads(
        [
          { path: 'a.bms', size: 10 },
          { path: 'b.wav', size: 10 },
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
          { path: 'a.bms', size: 11 },
          { path: 'b.wav', size: 10 },
          { path: 'c.wav', size: 10 },
          { path: 'd.wav', size: 10 },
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
});

describe('packagePathOf', () => {
  test('keeps the folder-relative path and turns backslashes into slashes', () => {
    expect(packagePathOf('a.bms', 'song/a.bms')).toBe('song/a.bms');
    expect(packagePathOf('a.bms', '')).toBe('a.bms');
    expect(packagePathOf('x', 'song\\sub\\x')).toBe('song/sub/x');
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
