import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The video a chart plays from its start without an object: bemaniaDX's `#VIDEOFILE`, or DXEmu's `#MOVIE`. A
 * `#VIDEOFILE` starts over whenever it ends and stays under every BGA image. A `#MOVIE` plays once, holds its last
 * frame, and takes the place of the still images of the base channel (`04`); a video there goes before it.
 */
export interface ChartVideoFile {
  readonly command: 'VIDEOFILE' | 'MOVIE';
  /** The file as the chart names it, relative to the chart's folder. */
  readonly path: string;
  /** `#VIDEOf/s`: how many frames play in a second; the file's own rate without it. */
  readonly framesPerSecond?: number;
  /** `#VIDEODLY`: the frame the video starts from. */
  readonly startFrame?: number;
  /** `#VIDEOCOLORS`: the colour depth it is shown at, in bits per pixel. */
  readonly colorBits?: number;
}

/** The video `chart` plays from its start, or `undefined` when it names none. `#VIDEOFILE` goes before `#MOVIE`. */
export function resolveChartVideoFile(chart: BeMusicJSON): ChartVideoFile | undefined {
  const { videoFile, videoFPS, videoDelay, videoColors, movie } = chart.bms;
  const path = videoFile?.trim();
  if (path) {
    return {
      command: 'VIDEOFILE',
      path,
      ...(videoFPS !== undefined && videoFPS > 0 ? { framesPerSecond: videoFPS } : {}),
      ...(videoDelay !== undefined && videoDelay > 0 ? { startFrame: videoDelay } : {}),
      ...(videoColors !== undefined && videoColors > 0 ? { colorBits: videoColors } : {}),
    };
  }
  const moviePath = movie?.trim();
  return moviePath ? { command: 'MOVIE', path: moviePath } : undefined;
}

/**
 * The key a chart's video is loaded under, for the stage of a NONSTOP course it belongs to (0 outside one). It is longer
 * than any `#BMPxx` key, so it names no slot of the chart.
 */
export function chartVideoFileKey(stage = 0): string {
  return `videofile:${stage}`;
}

/** Whether how `file` plays depends on the frame rate the file itself has. */
export function needsVideoFrameRate(file: ChartVideoFile): boolean {
  return file.framesPerSecond !== undefined || file.startFrame !== undefined;
}

/** How a chart's video runs against the chart's time. */
export interface VideoFilePlayback {
  readonly command: ChartVideoFile['command'];
  /** Seconds of the video per second of the chart. */
  readonly rate: number;
  /** Where in the video the chart starts it. */
  readonly startSeconds: number;
}

/**
 * How `file` plays when its own frame rate is `frameRate`. Without a known rate `#VIDEOf/s` and `#VIDEODLY` have
 * nothing to count in, and the video plays from its start at its own rate. `stageRate` is the time-stretch of its
 * NONSTOP stage.
 */
export function resolveVideoFilePlayback(
  file: ChartVideoFile,
  frameRate: number | undefined,
  stageRate = 1,
): VideoFilePlayback {
  const known = frameRate !== undefined && Number.isFinite(frameRate) && frameRate > 0 ? frameRate : undefined;
  const speed = known === undefined || file.framesPerSecond === undefined ? 1 : file.framesPerSecond / known;
  return {
    command: file.command,
    rate: speed * stageRate,
    startSeconds: known === undefined || file.startFrame === undefined ? 0 : file.startFrame / known,
  };
}

/**
 * The position in the video `elapsedSeconds` of chart time after its start. A `#VIDEOFILE` starts over at
 * `durationSeconds` once that is known; a `#MOVIE` runs on past it, which stands for its last frame.
 */
export function resolveVideoFilePosition(
  playback: VideoFilePlayback,
  elapsedSeconds: number,
  durationSeconds: number,
): number {
  const position = playback.startSeconds + Math.max(0, elapsedSeconds) * playback.rate;
  return playback.command === 'VIDEOFILE' && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? position % durationSeconds
    : position;
}

/** The bits each of red, green and blue keeps. */
export type VideoColorDepth = readonly [red: number, green: number, blue: number];

/**
 * The colour depth a `#VIDEOCOLORS` of `bits` shows the video at: 16 is RGB 5-6-5, 15 is 5-5-5 and 8 is 3-3-2.
 * `undefined` leaves the colours alone, for 24 bits and more and for a depth that needs a palette of its own.
 */
export function resolveVideoColorDepth(bits: number | undefined): VideoColorDepth | undefined {
  switch (bits) {
    case 16:
      return [5, 6, 5];
    case 15:
      return [5, 5, 5];
    case 8:
      return [3, 3, 2];
    case undefined:
    default:
      return undefined;
  }
}

/**
 * Rounds every pixel of an RGBA image down to `depth` in place, stretched back to 0–255; alpha is kept. An RGB image has
 * 3 `bytesPerPixel`.
 */
export function reduceVideoColors(
  pixels: Uint8Array | Uint8ClampedArray,
  depth: VideoColorDepth,
  bytesPerPixel: 3 | 4 = 4,
): void {
  const tables = depth.map((bits) =>
    Uint8Array.from({ length: 256 }, (_, value) => Math.round(((value >> (8 - bits)) * 255) / (2 ** bits - 1))),
  );
  const [red, green, blue] = tables as [Uint8Array, Uint8Array, Uint8Array];
  for (let offset = 0; offset + bytesPerPixel <= pixels.length; offset += bytesPerPixel) {
    pixels[offset] = red[pixels[offset]!]!;
    pixels[offset + 1] = green[pixels[offset + 1]!]!;
    pixels[offset + 2] = blue[pixels[offset + 2]!]!;
  }
}
