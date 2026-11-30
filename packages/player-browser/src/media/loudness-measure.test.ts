import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { FFMPEG_CORE_VERSION, type FFmpegInstance } from './ffmpeg-instance.ts';
import { LoudnessMeasurementCancelledError, measureLoudness, prepareLoudnessMeasurement } from './loudness-measure.ts';

type LogListener = (event: { type: string; message: string }) => void;

/** An ffmpeg that logs `lines` while it runs and exits with `code`; it records what it was asked. */
function fakeFFmpeg(lines: readonly string[], code = 0) {
  const listeners = new Set<LogListener>();
  const files = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const ffmpeg = {
    writeFile: async (path: string, data: Uint8Array) => {
      calls.push(`write ${path} ${data.byteLength}`);
      files.set(path, data);
      return true;
    },
    readFile: async () => new Uint8Array(),
    exec: async (args: string[], timeout?: number) => {
      calls.push(`exec ${args.at(-1)} timeout=${timeout}`);
      // A line from before the run, from someone else's listener, would not reach this run's.
      for (const message of lines) for (const listener of listeners) listener({ type: 'stderr', message });
      return code;
    },
    deleteFile: async (path: string) => {
      calls.push(`delete ${path}`);
      return files.delete(path);
    },
    on: (_event: string, listener: LogListener) => listeners.add(listener),
    off: (_event: string, listener: LogListener) => listeners.delete(listener),
  } as unknown as FFmpegInstance;
  return { ffmpeg, calls, files, listeners };
}

const STATS = [
  '[Parsed_ebur128_0 @ 0x1] Summary:',
  '',
  '  Integrated loudness:',
  '    I:          -9.5 LUFS',
  '    Threshold: -19.5 LUFS',
  '',
  '  True peak:',
  '    Peak:       -0.4 dBFS',
];

describe('measureLoudness', () => {
  it('measures the PCM and cleans up after itself', async () => {
    const fake = fakeFFmpeg(STATS);
    const measurement = await measureLoudness(new Uint8Array(16), {
      timeoutMs: 30_000,
      ffmpeg: async () => fake.ffmpeg,
    });
    expect(measurement).toEqual({ integratedLufs: -9.5, truePeakDbtp: -0.4 });
    expect(fake.calls).toEqual([
      expect.stringMatching(/^write loudness-\d+\.f32 16$/),
      'exec - timeout=30000',
      expect.stringMatching(/^delete loudness-\d+\.f32$/),
    ]);
    expect(fake.files.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
  });

  it('fails on a non-zero exit, still cleaning up', async () => {
    const fake = fakeFFmpeg(STATS, 1);
    await expect(
      measureLoudness(new Uint8Array(8), { timeoutMs: 10, ffmpeg: async () => fake.ffmpeg }),
    ).rejects.toThrow('exited with 1');
    expect(fake.files.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
  });

  it('fails when the log holds no summary (a core without ebur128)', async () => {
    const fake = fakeFFmpeg(["No such filter: 'ebur128'"]);
    await expect(
      measureLoudness(new Uint8Array(8), { timeoutMs: 10, ffmpeg: async () => fake.ffmpeg }),
    ).rejects.toThrow('Missing loudness summary');
  });

  it('does not run a cancelled job', async () => {
    const fake = fakeFFmpeg(STATS);
    await expect(
      measureLoudness(new Uint8Array(8), { timeoutMs: 10, isCancelled: () => true, ffmpeg: async () => fake.ffmpeg }),
    ).rejects.toBeInstanceOf(LoudnessMeasurementCancelledError);
    expect(fake.calls).toEqual([]);
  });

  it('runs jobs one at a time', async () => {
    const order: string[] = [];
    const slow = fakeFFmpeg(STATS);
    const exec = slow.ffmpeg.exec.bind(slow.ffmpeg);
    slow.ffmpeg.exec = async (args, timeout) => {
      order.push('start');
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('end');
      return exec(args, timeout);
    };
    await Promise.all([
      measureLoudness(new Uint8Array(8), { timeoutMs: 10, ffmpeg: async () => slow.ffmpeg }),
      measureLoudness(new Uint8Array(8), { timeoutMs: 10, ffmpeg: async () => slow.ffmpeg }),
    ]);
    expect(order).toEqual(['start', 'end', 'start', 'end']);
  });
});

describe('prepareLoudnessMeasurement', () => {
  it('starts loading ffmpeg and swallows a failed load', async () => {
    const loads: string[] = [];
    prepareLoudnessMeasurement(async () => {
      loads.push('load');
      throw new Error('offline');
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loads).toEqual(['load']);
  });
});

describe('FFMPEG_CORE_VERSION', () => {
  it('names the installed @ffmpeg/core', () => {
    const entry = createRequire(import.meta.url).resolve('@ffmpeg/core');
    // `dist/umd/ffmpeg-core.js` → the package root.
    const manifest = JSON.parse(readFileSync(join(dirname(entry), '..', '..', 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(FFMPEG_CORE_VERSION).toBe(manifest.version);
  });
});
