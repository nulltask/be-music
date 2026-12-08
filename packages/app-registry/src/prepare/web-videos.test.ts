import { describe, expect, test } from 'vite-plus/test';
import type { Rights } from '@be-music/registry-schema';
import type { VideoConverter } from '../convert/converter.ts';
import type { ClaimedJob, JobRunner } from '../jobs/runner.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { convertWebVideos, isWebVideoSource } from './web-videos.ts';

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
      advance: async ({ sourceSha256 }) => {
        const call = (calls.get(sourceSha256) ?? 0) + 1;
        calls.set(sourceSha256, call);
        if (call === 1) return { state: 'running' };
        if (call === 2) return { state: 'running', fraction: 0.5 };
        return { state: 'done', sha256: sha('f'), size: 10 };
      },
    };
    const runner = { env: { ARTIFACTS: artifacts }, now: () => 0, videoConverter } as unknown as JobRunner;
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
    expect(reports).toEqual([
      ['video', 0, 1],
      ['video', 0, 1],
      ['video', 0.5, 1],
    ]);
  });
});
