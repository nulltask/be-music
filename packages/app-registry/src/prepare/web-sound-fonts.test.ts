import { describe, expect, test } from 'vite-plus/test';
import type { VideoConversionRequest, VideoConverter } from '../convert/converter.ts';
import { MAX_SOUND_FONT_INPUT_BYTES } from '../convert/recipes.ts';
import type { ClaimedJob, JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { convertWebSoundFonts, soundFontConversionKey, soundFontSources } from './web-sound-fonts.ts';

const sha = (letter: string) => letter.repeat(64);

describe('soundFontSources', () => {
  test('lists the fonts the charts name among the delivered paths, once by hash, in path order', () => {
    const report = {
      charts: [
        { soundFontPath: 'song/b.sf2' },
        { soundFontPath: 'song/a.sf2' },
        { soundFontPath: 'song/copy.sf2' },
        { soundFontPath: 'song/undelivered.sf2' },
        {},
      ],
      files: [
        { path: 'song/a.sf2', sha256: sha('a'), size: 10 },
        { path: 'song/b.sf2', sha256: sha('b'), size: 20 },
        { path: 'song/copy.sf2', sha256: sha('a'), size: 10 },
        { path: 'song/undelivered.sf2', sha256: sha('c'), size: 30 },
      ],
    } as unknown as ScanReport;
    expect(soundFontSources(report, ['song/a.sf2', 'song/b.sf2', 'song/copy.sf2'])).toEqual([
      { path: 'song/a.sf2', sha256: sha('a'), size: 10 },
      { path: 'song/b.sf2', sha256: sha('b'), size: 20 },
    ]);
  });

  test('keeps what every chart that names a font plays on it, the charts of a copy included', () => {
    const report = {
      charts: [
        { soundFontPath: 'song/a.sf2', soundFontNotes: ['P0 B0 N60 V100'] },
        { soundFontPath: 'song/copy.sf2', soundFontNotes: ['D B0 N38', 'P0 B0 N60 V100'] },
        { soundFontPath: 'song/b.sf2', soundFontNotes: ['P1 B0 N60'] },
        // Scanned before the notes were listed: its font is kept whole.
        { soundFontPath: 'song/b.sf2' },
      ],
      files: [
        { path: 'song/a.sf2', sha256: sha('a'), size: 10 },
        { path: 'song/b.sf2', sha256: sha('b'), size: 20 },
        { path: 'song/copy.sf2', sha256: sha('a'), size: 10 },
      ],
    } as unknown as ScanReport;
    expect(soundFontSources(report, ['song/a.sf2', 'song/b.sf2', 'song/copy.sf2'])).toEqual([
      { path: 'song/a.sf2', sha256: sha('a'), size: 10, notes: ['D B0 N38', 'P0 B0 N60 V100'] },
      { path: 'song/b.sf2', sha256: sha('b'), size: 20 },
    ]);
  });
});

describe('soundFontConversionKey', () => {
  test("is the font's hash for a font kept whole, and a hash of the font and its notes otherwise", () => {
    expect(soundFontConversionKey({ sha256: sha('a') })).toBe(sha('a'));
    const key = soundFontConversionKey({ sha256: sha('a'), notes: ['P0 B0 N60'] });
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toBe(sha('a'));
    expect(soundFontConversionKey({ sha256: sha('a'), notes: ['P0 B0 N60'] })).toBe(key);
    expect(soundFontConversionKey({ sha256: sha('a'), notes: ['P0 B0 N61'] })).not.toBe(key);
    expect(soundFontConversionKey({ sha256: sha('b'), notes: ['P0 B0 N60'] })).not.toBe(key);
  });
});

describe('convertWebSoundFonts', () => {
  function setup(results: Record<string, { sha256: string; size: number } | 'failed'>) {
    const requests: VideoConversionRequest[] = [];
    const looks = new Map<string, number>();
    const videoConverter: VideoConverter = {
      pollMs: 0,
      probe: async () => undefined,
      advance: async (request) => {
        requests.push(request);
        const look = (looks.get(request.sourceSha256) ?? 0) + 1;
        looks.set(request.sourceSha256, look);
        if (look === 1) return { state: 'running' };
        const result = results[request.sourceSha256]!;
        return result === 'failed' ? { state: 'failed', reason: 'refused' } : { state: 'done', ...result };
      },
    };
    // A D1 with no pointer recorded yet, which keeps the ones written.
    const written: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ sql, values }) }),
      batch: async (statements: { sql: string; values: unknown[] }[]) =>
        statements.map((statement) => {
          if (statement.sql.trimStart().startsWith('insert')) written.push(statement.values);
          return { results: [] };
        }),
    };
    const artifacts = { get: async () => null, head: async () => null };
    const runner = { env: { ARTIFACTS: artifacts, DB: db }, now: () => 0, videoConverter } as unknown as JobRunner;
    return { runner, requests, written };
  }
  const job: ClaimedJob = { id: 'job', draft_id: 'draft', generation: 1, attempts: 1, kind: 'prepare' };
  const blobKey = (sha256: string) => `blobs/${sha256}`;

  test('compresses each font in the video Container and delivers the smaller result', async () => {
    const { runner, requests, written } = setup({
      [sha('a')]: { sha256: sha('e'), size: 40 },
      // Every sample was compressed already: the bank came back as large.
      [sha('b')]: { sha256: sha('f'), size: 200 },
      [sha('c')]: 'failed',
    });
    const reports: [string, number, number][] = [];
    const result = await convertWebSoundFonts(runner, job, {
      sources: [
        { path: 'song/a.sf2', sha256: sha('a'), size: 100 },
        { path: 'song/b.sf3', sha256: sha('b'), size: 200 },
        { path: 'song/c.sf2', sha256: sha('c'), size: 300 },
        { path: 'song/huge.sf2', sha256: sha('d'), size: MAX_SOUND_FONT_INPUT_BYTES + 1 },
      ],
      rights: { derivatives: true },
      blobKey,
      progress: async (stage, done, total) => void reports.push([stage, done, total]),
    });
    expect(result).toEqual({
      soundFonts: new Map([[sha('a'), { sha256: sha('e'), size: 40, mediaType: 'application/octet-stream' }]]),
      kept: 3,
      sourceBytes: 100,
      convertedBytes: 40,
    });
    expect(requests[0]).toEqual({
      recipeId: 'soundfont-sfe-vorbis-2',
      inputExtension: 'sf2',
      sourceSha256: sha('a'),
      sourceKey: `blobs/${sha('a')}`,
      outputKeyPrefix: 'blobs/',
    });
    expect(requests.some((request) => request.sourceSha256 === sha('d'))).toBe(false);
    // Recorded by recipe and source: the result, the font that was no smaller and the one that failed.
    expect(written.map((values) => values.slice(0, 5))).toEqual(
      expect.arrayContaining([
        ['soundfont-sfe-vorbis-2', sha('a'), sha('e'), 40, null],
        ['soundfont-sfe-vorbis-2', sha('b'), null, null, 'not-smaller'],
        ['soundfont-sfe-vorbis-2', sha('c'), null, null, 'conversion-failed'],
      ]),
    );
    expect(reports.every(([stage]) => stage === 'soundfont')).toBe(true);
    expect(reports.at(-1)).toEqual(['soundfont', 3, 3]);
  });

  test('trims a font to its notes and records it under the font and its notes', async () => {
    const { runner, requests, written } = setup({ [sha('a')]: { sha256: sha('e'), size: 40 } });
    const source = { path: 'song/a.sf2', sha256: sha('a'), size: 100, notes: ['P0 B0 N60 V100'] };
    const result = await convertWebSoundFonts(runner, job, {
      sources: [source],
      rights: { derivatives: true },
      blobKey,
    });
    expect(result?.soundFonts.get(sha('a'))).toMatchObject({ sha256: sha('e'), size: 40 });
    const key = soundFontConversionKey(source);
    expect(requests[0]).toMatchObject({
      sourceSha256: sha('a'),
      sourceKey: `blobs/${sha('a')}`,
      conversionKey: key,
      soundFontNotes: ['P0 B0 N60 V100'],
    });
    expect(written.map((values) => values.slice(0, 4))).toEqual([['soundfont-sfe-vorbis-2', key, sha('e'), 40]]);
  });

  test('converts nothing without the derivatives right or a video Container', async () => {
    const { runner, requests } = setup({});
    const sources = [{ path: 'a.sf2', sha256: sha('a'), size: 1 }];
    expect(await convertWebSoundFonts(runner, job, { sources, rights: { derivatives: false }, blobKey })).toBe(
      undefined,
    );
    const without = { ...runner, videoConverter: undefined } as unknown as JobRunner;
    expect(await convertWebSoundFonts(without, job, { sources, rights: { derivatives: true }, blobKey })).toBe(
      undefined,
    );
    expect(requests).toEqual([]);
  });
});
