import { describe, expect, test } from 'vite-plus/test';
import type { Rights } from '@be-music/registry-schema';
import type { VideoConverter } from '../convert/converter.ts';
import type { ClaimedJob, JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import {
  chooseVideoSource,
  convertWebVideos,
  groupVideos,
  isBGAVideoSource,
  isWebVideoSource,
  pickVideoSource,
  videoCandidates,
} from './web-videos.ts';

describe('isWebVideoSource', () => {
  test('names the formats no browser plays as they are', () => {
    for (const path of ['bga.mpg', 'song/BGA.MPEG', 'a.m1v', 'a.m2v', 'a.avi', 'movie.WMV']) {
      expect(isWebVideoSource(path), path).toBe(true);
    }
  });

  test('leaves the formats a browser plays, and what is no video', () => {
    for (const path of ['a.mp4', 'a.m4v', 'a.webm', 'a.mov', 'a.mkv', 'a.bmp', 'a.wav', 'mpg', 'a.mpg/b.png']) {
      expect(isWebVideoSource(path), path).toBe(false);
    }
  });
});

describe('videoCandidates', () => {
  const file = (path: string, sha256 = path) => ({ path, sha256 });

  test('lists the named file first, then its other formats in the same folder by path', () => {
    const files = [
      file('song/bga.wmv'),
      file('song/BGA.mp4'),
      file('song/bga.mpg'),
      file('song/bga.png'),
      file('other/bga.mp4'),
      file('song/bga2.avi'),
    ];
    expect(videoCandidates([file('song/bga.mpg')], files).map((candidate) => candidate.path)).toEqual([
      'song/bga.mpg',
      'song/BGA.mp4',
      'song/bga.wmv',
    ]);
    expect(isBGAVideoSource('a.MKV')).toBe(true);
    expect(isBGAVideoSource('a.png')).toBe(false);
  });

  test('lists a file two names share once', () => {
    const files = [file('song/bga.mpg', 'same'), file('song/bga.avi', 'same')];
    expect(videoCandidates([files[0]!], files)).toEqual([files[0]]);
  });
});

describe('pickVideoSource', () => {
  const frame = (width: number, height: number) => ({ width, height });
  type Candidate = { path: string; frame?: { width: number; height: number } };

  test('picks the largest frame, whatever its format', () => {
    const named = { path: 'bga.mpg', frame: frame(352, 240) };
    const large = { path: 'bga.mp4', frame: frame(1280, 720) };
    expect(pickVideoSource([named, { path: 'bga.wmv', frame: frame(640, 480) }, large])).toBe(large);
  });

  test('keeps the earlier one on a tie, and passes over one it could not measure', () => {
    const named = { path: 'bga.mpg', frame: frame(640, 480) };
    expect(pickVideoSource([named, { path: 'bga.mp4', frame: frame(480, 640) }])).toBe(named);
    expect(pickVideoSource<Candidate>([{ path: 'bga.mpg' }, named])).toBe(named);
    expect(pickVideoSource<Candidate>([{ path: 'bga.mpg' }])).toBeUndefined();
  });
});

describe('convertWebVideos', () => {
  const sha = (letter: string) => letter.repeat(64);

  test('reports the videos that ended plus how far the running ones are', async () => {
    const stored = new Map<string, string>();
    const artifacts = {
      get: async () => null,
      head: async () => null,
      put: async (key: string, body: string) => void stored.set(key, body),
    };
    // The video is found running twice, the second time halfway through, and then done.
    const calls = new Map<string, number>();
    const videoConverter: VideoConverter = {
      pollMs: 0,
      probe: async () => undefined,
      advance: async ({ sourceSha256 }) => {
        const call = (calls.get(sourceSha256) ?? 0) + 1;
        calls.set(sourceSha256, call);
        if (call === 1) return { state: 'running' };
        if (call === 2) return { state: 'running', fraction: 0.5 };
        return { state: 'done', sha256: sha('f'), size: 10 };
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
    const runner = { env: { ARTIFACTS: artifacts, DB: db }, now: () => 0, videoConverter } as unknown as JobRunner;
    const job: ClaimedJob = { id: 'job', draft_id: 'draft', generation: 1, attempts: 1, kind: 'prepare' };
    const reports: [string, number, number][] = [];
    const result = await convertWebVideos(runner, job, {
      report: {
        files: [{ path: 'bga.mpg', sha256: sha('a'), size: 100 }],
      } as unknown as ScanReport,
      assetPaths: ['bga.mpg'],
      rights: { derivatives: true } as Rights,
      blobKey: (sha256) => `blobs/${sha256}`,
      progress: async (stage, done, total) => void reports.push([stage, done, total]),
    });
    expect(result?.videos.size).toBe(1);
    // The result is recorded by recipe and source, so a rerun does not convert it again.
    expect(written.map((values) => values.slice(1, 5))).toEqual([[sha('a'), sha('f'), 10, null]]);
    expect(reports).toEqual([
      ['video', 0, 1],
      ['video', 0, 1],
      ['video', 0.5, 1],
    ]);
  });
});

describe('groupVideos', () => {
  const file = (path: string, sha256 = path, size = 1) => ({ path, sha256, size });

  test('groups the named videos with every other format of the same folder and name', () => {
    const files = [
      file('song/bga.wmv'),
      file('song/bga.mpg'),
      file('song/end.avi'),
      file('song/bga.wav'),
      file('song/unused.mpg'),
    ];
    expect(groupVideos(files, ['song/bga.mpg', 'song/end.avi', 'song/bga.wav', 'song/missing.mpg'])).toEqual([
      { named: [files[1]], candidates: [files[1], files[0]] },
      { named: [files[2]], candidates: [files[2]] },
    ]);
  });

  test('names a file two paths share once, and leaves out one too large to convert', () => {
    const files = [file('a.mpg', 'same'), file('A.avi', 'same'), file('a.wmv', 'large', Number.MAX_SAFE_INTEGER)];
    expect(groupVideos(files, ['a.mpg', 'A.avi'])).toEqual([{ named: [files[0]], candidates: [files[0]] }]);
  });
});

describe('chooseVideoSource', () => {
  const mpg = { path: 'bga.mpg', sha256: 'mpg' };
  const mp4 = { path: 'bga.mp4', sha256: 'mp4' };

  test('takes the largest frame measured, and the named file where none was', () => {
    const group = { named: [mpg], candidates: [mpg, mp4] };
    const frames = new Map([
      ['mpg', { width: 320, height: 240 }],
      ['mp4', { width: 640, height: 480 }],
    ]);
    expect(chooseVideoSource(group, frames)).toBe(mp4);
    expect(chooseVideoSource(group, new Map())).toBe(mpg);
  });

  test('converts no video a browser plays as it is', () => {
    expect(chooseVideoSource({ named: [mp4], candidates: [mp4] }, new Map())).toBeUndefined();
  });
});
