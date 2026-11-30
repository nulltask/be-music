/**
 * Measures a loudness analysis mix with ffmpeg.wasm's `ebur128` (see `runtime/loudness.ts`), on the page's shared
 * instance and in its queue, so it never runs beside a BGA transcode.
 */
import { logger } from '../logger.ts';
import { buildLoudnessMeasureArgs, parseLoudnessSummary, type LoudnessMeasurement } from '../runtime/loudness.ts';
import { FFMPEG_CORE_VERSION, loadFFmpeg, withExclusiveFFmpeg, type FFmpegInstance } from './ffmpeg-instance.ts';

const log = logger('loudness');

/** What measures: the `ebur128` summary as this module reads it, in the core the player serves. */
export const LOUDNESS_ANALYZER_VERSION = `ebur128-v1/@ffmpeg/core@${FFMPEG_CORE_VERSION}`;

/** Thrown when a measurement was cancelled before ffmpeg ran it. */
export class LoudnessMeasurementCancelledError extends Error {
  public constructor() {
    super('Loudness measurement cancelled');
    this.name = 'LoudnessMeasurementCancelledError';
  }
}

export interface MeasureLoudnessOptions {
  /** How long ffmpeg may run; past it the run is aborted and the measurement fails. */
  timeoutMs: number;
  /** Checked once the queue reaches the job: a cancelled job does not run. */
  isCancelled?: () => boolean;
  /** The instance to run on (tests); the page's shared one by default. */
  ffmpeg?: () => Promise<FFmpegInstance>;
}

let nextRunId = 0;

/**
 * Starts loading the page's ffmpeg instance, if it has not, so a measurement that follows does not wait for the core to
 * download and compile: the analysis calls it as it starts rendering a mix. A failed load is only logged; the
 * measurement loads again and reports it.
 */
export function prepareLoudnessMeasurement(ffmpeg: () => Promise<FFmpegInstance> = loadFFmpeg): void {
  ffmpeg().catch((error: unknown) => log.debug('ffmpeg preload for the loudness analysis failed', error));
}

/**
 * Measures `pcm` (raw stereo 48 kHz `f32le`, `encodeStereoF32LE`). The bytes are handed to ffmpeg's worker, which
 * may take their buffer: do not use `pcm` afterwards. The file written for the run is deleted however it ends.
 */
export function measureLoudness(pcm: Uint8Array, options: MeasureLoudnessOptions): Promise<LoudnessMeasurement> {
  return withExclusiveFFmpeg(async () => {
    if (options.isCancelled?.() === true) throw new LoudnessMeasurementCancelledError();
    const ffmpeg = await (options.ffmpeg ?? loadFFmpeg)();
    if (options.isCancelled?.() === true) throw new LoudnessMeasurementCancelledError();
    nextRunId += 1;
    const path = `loudness-${nextRunId}.f32`;
    // The queue runs one job at a time, so every line logged meanwhile is this run's.
    const lines: string[] = [];
    const onLog = ({ message }: { type: string; message: string }): void => {
      lines.push(message);
    };
    ffmpeg.on('log', onLog);
    try {
      await ffmpeg.writeFile(path, pcm);
      const code = await ffmpeg.exec(buildLoudnessMeasureArgs(path), options.timeoutMs);
      if (code !== 0) throw new Error(`Loudness analysis failed: ffmpeg exited with ${code}`);
      return parseLoudnessSummary(lines.join('\n'));
    } finally {
      ffmpeg.off('log', onLog);
      try {
        await ffmpeg.deleteFile(path);
      } catch (error) {
        // The file never landed, or the worker is gone.
        log.debug('loudness input cleanup failed', error);
      }
    }
  });
}
