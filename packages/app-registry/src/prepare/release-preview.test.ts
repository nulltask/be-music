import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { VideoConversion, VideoConversionRequest, VideoConverter } from '../convert/converter.ts';
import { MAX_PREVIEW_INPUT_BYTES } from '../convert/recipes.ts';
import type { ClaimedJob, JobRunner } from '../jobs/runner.ts';
import type { ScanChart, ScanReport } from '../scan/analyze.ts';
import { fileRoleOf } from '../scan/analyze.ts';
import { generateReleasePreview, previewConversionKey, previewSource } from './release-preview.ts';

const sha = (letter: string) => letter.repeat(64);

type Report = Pick<ScanReport, 'charts' | 'files'>;

/** A report of `charts` and of the files they name, each of `sizes` bytes or 10. */
function reportOf(charts: (Partial<ScanChart> & { path: string })[], sizes: Record<string, number> = {}): Report {
  const paths = [...new Set(charts.flatMap((chart) => [chart.path, ...(chart.assetRefs ?? [])]))];
  return {
    charts: charts.map((chart) => ({
      format: 'bms',
      features: [],
      assetRefs: [],
      missingAudio: [],
      resolutionComplete: true,
      ...chart,
    })),
    files: paths.map((path, index) => ({
      path,
      sha256: (index + 1).toString(16).padStart(64, '0'),
      size: sizes[path] ?? 10,
      role: fileRoleOf(path),
    })),
  } as unknown as Report;
}
const notes = (count: number) => ({
  stats: { bpmMin: 1, bpmMax: 1, notes: count, durationSeconds: 1, noteCountAlgorithm: 'be-music-unconditional-v0' },
});

describe('previewSource', () => {
  const pick = (charts: Parameters<typeof reportOf>[0]) =>
    previewSource(reportOf(charts.map((chart) => ({ assetRefs: ['a.wav'], ...chart }))))?.chart.path;

  test('takes the chart with the most notes, and the first path of those with as many', () => {
    expect(
      pick([
        { path: 'normal.bms', ...notes(300) },
        { path: 'b.bms', ...notes(900) },
        { path: 'a.bms', ...notes(900) },
        { path: 'unmeasured.bms' },
      ]),
    ).toBe('a.bms');
  });

  test('passes over a chart that misses a sound, and one with #RANDOM or without its font while there is another', () => {
    const random = { path: 'random.bms', features: ['random'], ...notes(2000) };
    const fontless = { path: 'fontless.bmd', format: 'bmd' as const, ...notes(3000) };
    const partial = { path: 'partial.bms', resolutionComplete: false, ...notes(4000) };
    expect(pick([partial, fontless, random, { path: 'plain.bms', ...notes(10) }])).toBe('plain.bms');
    expect(pick([partial, fontless, random])).toBe('random.bms');
    expect(pick([partial, fontless])).toBe('fontless.bmd');
    expect(pick([partial])).toBeUndefined();
  });

  test('takes the delivered chart that misses the fewest sounds', () => {
    const accepted = (path: string, missingAudio: string[]) => ({ path, missingAudio, ...notes(900) });
    expect(pick([accepted('two.bms', ['x', 'y']), accepted('whole.bms', []), accepted('one.bms', ['x'])])).toBe(
      'whole.bms',
    );
    expect(pick([accepted('a-two.bms', ['x', 'y']), accepted('one.bms', ['x'])])).toBe('one.bms');
  });

  test('lists the sounds and the SoundFont of the chart, and no image or video', () => {
    const report = reportOf([
      {
        path: 'song/a.bmd',
        format: 'bmd',
        soundFontPath: 'song/font.sf2',
        assetRefs: ['song/z.ogg', 'song/a.wav', 'song/bga.mpg', 'song/back.png', 'song/font.sf2', 'song/z.ogg'],
      },
    ]);
    const source = previewSource(report)!;
    expect(source.sounds.map((file) => file.path)).toEqual(['song/a.wav', 'song/font.sf2', 'song/z.ogg']);
    expect(Object.keys(source.chart)).toEqual(['path', 'sha256', 'size']);
  });

  test('leaves out a chart’s MIDI file and the font only it plays', () => {
    const assetRefs = ['song/a.wav', 'song/song.mid', 'song/font.sf2'];
    const midi = { path: 'song/a.bms', soundFontPath: 'song/font.sf2' };
    const source = previewSource(reportOf([{ ...midi, assetRefs }]))!;
    expect(source.sounds.map((file) => file.path)).toEqual(['song/a.wav']);
    expect(previewSource(reportOf([{ ...midi, assetRefs: assetRefs.slice(1) }]))).toBeUndefined();
  });

  test('has nothing for a chart without sounds, or with more of them than the Container renders', () => {
    expect(previewSource(reportOf([{ path: 'a.bms', assetRefs: ['back.png'] }]))).toBeUndefined();
    const charts = [{ path: 'a.bms', assetRefs: ['a.wav', 'b.ogg'] }];
    expect(previewSource(reportOf(charts, { 'a.wav': MAX_PREVIEW_INPUT_BYTES - 20 }))).toBeDefined();
    expect(previewSource(reportOf(charts, { 'a.wav': MAX_PREVIEW_INPUT_BYTES }))).toBeUndefined();
    // Compressed sounds take many times their size once decoded.
    expect(previewSource(reportOf(charts, { 'b.ogg': 200 * 1024 * 1024 }))).toBeUndefined();
  });
});

describe('previewConversionKey', () => {
  test('changes with the chart, with a sound and with a name, and is a hash', () => {
    const source = previewSource(reportOf([{ path: 'a.bms', assetRefs: ['a.wav', 'b.wav'] }]))!;
    const key = previewConversionKey(source);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(previewConversionKey(structuredClone(source))).toBe(key);
    const [first, second] = source.sounds as [(typeof source.sounds)[0], (typeof source.sounds)[0]];
    const others = [
      { ...source, chart: { ...source.chart, sha256: sha('f') } },
      { ...source, sounds: [first] },
      { ...source, sounds: [first, { ...second, sha256: sha('f') }] },
      { ...source, sounds: [first, { ...second, path: 'c.wav' }] },
    ];
    expect(new Set([key, ...others.map(previewConversionKey)]).size).toBe(5);
  });
});

describe('generateReleasePreview', () => {
  afterEach(() => vi.restoreAllMocks());

  const job: ClaimedJob = { id: 'job', draft_id: 'draft', generation: 1, attempts: 1, kind: 'prepare' };
  const report = reportOf([{ path: 'song/a.bms', assetRefs: ['song/a.wav'] }]);
  const blobKey = (sha256: string) => `blobs/${sha256}`;
  const input = { report, rights: { derivatives: true }, blobKey };

  /** A runner whose video Container gives `answers` in turn, the last one again and again. */
  function setup(answers: (VideoConversion | Error)[], options: { leaseLost?: boolean; stepMs?: number } = {}) {
    const requests: VideoConversionRequest[] = [];
    const videoConverter: VideoConverter = {
      pollMs: 0,
      probe: async () => undefined,
      advance: async (request) => {
        requests.push(request);
        const answer = answers[Math.min(requests.length, answers.length) - 1]!;
        if (answer instanceof Error) throw answer;
        return answer;
      },
    };
    const written: unknown[][] = [];
    const statement = (sql: string, values: unknown[]) => ({
      sql,
      values,
      run: async () => ({ meta: { changes: options.leaseLost === true ? 0 : 1 } }),
      first: async () => null,
    });
    const db = {
      prepare: (sql: string) => ({ bind: (...values: unknown[]) => statement(sql, values) }),
      batch: async (statements: { sql: string; values: unknown[] }[]) =>
        statements.map((one) => {
          if (one.sql.trimStart().startsWith('insert')) written.push(one.values);
          return { results: [], meta: { changes: 1 } };
        }),
    };
    let clock = 0;
    const runner = {
      env: { ARTIFACTS: { get: async () => null, head: async () => null }, DB: db },
      now: () => (clock += options.stepMs ?? 0),
      videoConverter,
    } as unknown as JobRunner;
    return { runner, requests, written };
  }

  test('renders the chart with its sounds in the video Container and records the result', async () => {
    const { runner, requests, written } = setup([{ state: 'running' }, { state: 'done', sha256: sha('e'), size: 40 }]);
    const reports: [string, number, number][] = [];
    const preview = await generateReleasePreview(runner, job, {
      ...input,
      progress: async (stage, done, total) => void reports.push([stage, done, total]),
    });
    expect(preview).toEqual({ sha256: sha('e'), size: 40, mediaType: 'audio/ogg' });
    const key = previewConversionKey(previewSource(report)!);
    const [chart, sound] = report.files;
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual({
      recipeId: 'preview-ogg-0',
      inputExtension: 'bms',
      sourceSha256: chart!.sha256,
      sourceKey: `blobs/${chart!.sha256}`,
      outputKeyPrefix: 'blobs/',
      conversionKey: key,
      previewFiles: [
        { path: 'song/a.bms', key: `blobs/${chart!.sha256}`, size: 10 },
        { path: 'song/a.wav', key: `blobs/${sound!.sha256}`, size: 10 },
      ],
    });
    expect(written.map((values) => values.slice(0, 5))).toEqual([['preview-ogg-0', key, sha('e'), 40, null]]);
    expect(reports).toEqual([
      ['preview', 0, 1],
      ['preview', 1, 1],
    ]);
  });

  test('records a chart that cannot be rendered, so it is not tried again', async () => {
    const { runner, written } = setup([{ state: 'failed', reason: 'silence' }]);
    expect(await generateReleasePreview(runner, job, input)).toBeUndefined();
    expect(written.map((values) => values.slice(2, 5))).toEqual([[null, null, 'conversion-failed']]);
  });

  test('tries a call that failed again, and goes on without a preview when the Container cannot be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const down = new Error('no container instance is available');
    const passing = setup([down, { state: 'done', sha256: sha('e'), size: 40 }]);
    expect(await generateReleasePreview(passing.runner, job, input)).toMatchObject({ sha256: sha('e') });
    expect(warn).not.toHaveBeenCalled();

    const gone = setup([down]);
    expect(await generateReleasePreview(gone.runner, job, input)).toBeUndefined();
    expect(gone.requests).toHaveLength(3);
    // Nothing is recorded: the next preparation tries again.
    expect(gone.written).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('gives up on a preview that never ends', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { runner, written } = setup([{ state: 'running' }], { stepMs: 60_000 });
    expect(await generateReleasePreview(runner, job, input)).toBeUndefined();
    expect(written).toEqual([]);
  });

  test('stops with the job when its lease is lost', async () => {
    const { runner } = setup([{ state: 'running' }], { leaseLost: true, stepMs: 60_000 });
    await expect(generateReleasePreview(runner, job, input)).rejects.toThrow('cancelled or claimed again');
  });

  test('makes none without the derivatives right, a video Container or a chart to render', async () => {
    const { runner, requests } = setup([{ state: 'running' }]);
    expect(await generateReleasePreview(runner, job, { ...input, rights: { derivatives: false } })).toBeUndefined();
    const without = { ...runner, videoConverter: undefined } as unknown as JobRunner;
    expect(await generateReleasePreview(without, job, input)).toBeUndefined();
    const silent = reportOf([{ path: 'a.bms' }]);
    expect(await generateReleasePreview(runner, job, { ...input, report: silent })).toBeUndefined();
    expect(requests).toEqual([]);
  });
});
