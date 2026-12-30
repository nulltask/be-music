import { getANSIFrameAlpha } from './bga-alpha.ts';
import { applyBMSColorKey, isChartVideoPath, type BmsARGB, type ChartFolder } from '@be-music/chart-model';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { isAbortError, throwIfAborted } from '@be-music/shared-utils/core';
import { decodeVideoFramesStream, decodeVideoFramesToSourceFramesInWorker, type DecodedVideo } from './bga-video.ts';
import { DEFAULT_IMAGE_RESIZE_ALGORITHM, type ImageResizeAlgorithm } from '@be-music/player-engine/display';
import { decodeImageBuffer, type DecodedImage } from './bga-image.ts';
import {
  type FrameMode,
  type ANSIFrame,
  convertImageToSpecFrameOffThread,
  convertImageToSourceFrame,
} from './bga-frame.ts';
import {
  type TimedANSIFrame,
  type VideoFrameSource,
  type FrameSource,
  createStaticFrameSource,
  mapFrameSource,
} from './bga-frame-source.ts';

/** The still images `decodeImageBuffer` reads. A pack's `.webp` or `.gif` is passed over for one of these. */
const READABLE_IMAGE = /\.(?:bmp|png|jpe?g)$/iu;

async function loadImageAsSpecFrame(
  imagePath: string,
  mode: FrameMode,
  resizeAlgorithm = DEFAULT_IMAGE_RESIZE_ALGORITHM,
  signal?: AbortSignal,
  colorKey?: BmsARGB,
  swBGAColorKey?: BmsARGB,
): Promise<ANSIFrame | undefined> {
  if (!READABLE_IMAGE.test(imagePath)) return undefined;
  try {
    throwIfAborted(signal);
    const buffer = await readFile(imagePath, { signal });
    throwIfAborted(signal);
    const decoded = decodeImageBuffer(buffer, imagePath);
    if ((colorKey || swBGAColorKey) && !decoded.hasAlphaChannel) {
      for (let offset = 3; offset < decoded.data.length; offset += 4) decoded.data[offset] = 255;
    }
    if (colorKey) applyImageColorKey(decoded, colorKey);
    if (swBGAColorKey) applyBMSColorKey(decoded.data, swBGAColorKey, true);
    throwIfAborted(signal);
    return await convertImageToSpecFrameOffThread(
      decoded,
      colorKey || swBGAColorKey ? 'exbmp' : mode,
      resizeAlgorithm,
      signal,
    );
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return undefined;
  }
}

async function loadImageAsSourceFrame(
  imagePath: string,
  mode: FrameMode,
  signal?: AbortSignal,
  colorKey?: BmsARGB,
  swBGAColorKey?: BmsARGB,
): Promise<ANSIFrame | undefined> {
  if (!READABLE_IMAGE.test(imagePath)) return undefined;
  try {
    throwIfAborted(signal);
    const buffer = await readFile(imagePath, { signal });
    throwIfAborted(signal);
    const decoded = decodeImageBuffer(buffer, imagePath);
    if ((colorKey || swBGAColorKey) && !decoded.hasAlphaChannel) {
      for (let offset = 3; offset < decoded.data.length; offset += 4) decoded.data[offset] = 255;
    }
    if (colorKey) applyImageColorKey(decoded, colorKey);
    if (swBGAColorKey) applyBMSColorKey(decoded.data, swBGAColorKey, true);
    throwIfAborted(signal);
    return convertImageToSourceFrame(decoded, colorKey || swBGAColorKey ? 'exbmp' : mode);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return undefined;
  }
}

/** Key native pixels before scaling and before the terminal's binary alpha-mask conversion. */
function applyImageColorKey(image: DecodedImage, colorKey: BmsARGB): void {
  applyBMSColorKey(image.data, colorKey, image.hasAlphaChannel === true);
}

/**
 * How a BGA resource becomes frames. `'keyed-base'` is for a base or POOR image over the chart's `#VIDEOFILE`: a still
 * image loses its black, as a layer does, and a video keeps it.
 */
export type ResourceFrameMode = FrameMode | 'keyed-base';

export async function loadFrameSource(
  resourcePath: string,
  mode: ResourceFrameMode,
  _width: number,
  _height: number,
  imageResizeAlgorithm: ImageResizeAlgorithm = DEFAULT_IMAGE_RESIZE_ALGORITHM,
  videoBGAStreaming = true,
  signal?: AbortSignal,
  preserveSourceGeometry = false,
  colorKey?: BmsARGB,
  swBGAColorKey?: BmsARGB,
): Promise<FrameSource | undefined> {
  throwIfAborted(signal);
  const imageMode = mode === 'keyed-base' ? 'layer' : mode;
  const imageFrame = preserveSourceGeometry
    ? await loadImageAsSourceFrame(resourcePath, imageMode, signal, colorKey, swBGAColorKey)
    : await loadImageAsSpecFrame(resourcePath, imageMode, imageResizeAlgorithm, signal, colorKey, swBGAColorKey);
  if (imageFrame) {
    return createStaticFrameSource(imageFrame);
  }

  const video = await loadVideoAsFrameSource(
    resourcePath,
    swBGAColorKey || colorKey ? 'exbmp' : mode === 'keyed-base' ? 'base' : mode,
    videoBGAStreaming,
    signal,
    preserveSourceGeometry || swBGAColorKey !== undefined || colorKey !== undefined,
  );
  if (!video || (!swBGAColorKey && !colorKey)) return video;
  return mapFrameSource(video, (frame) => {
    const rgba = new Uint8Array(frame.width * frame.height * 4);
    for (let pixel = 0; pixel < frame.opaqueMask.length; pixel++) {
      rgba.set(frame.rgb.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
      rgba[pixel * 4 + 3] = getANSIFrameAlpha(frame, pixel);
    }
    if (colorKey) applyBMSColorKey(rgba, colorKey, false);
    if (swBGAColorKey) applyBMSColorKey(rgba, swBGAColorKey, true);
    return {
      ...frame,
      opaqueMask: Uint8Array.from(frame.opaqueMask, (_, pixel) => (rgba[pixel * 4 + 3] ? 1 : 0)),
      ...(frame.alpha ? { alpha: Uint8Array.from(frame.alpha, (_, pixel) => rgba[pixel * 4 + 3]!) } : {}),
    };
  });
}

export async function loadVideoAsFrameSource(
  videoPath: string,
  mode: FrameMode,
  videoBGAStreaming = true,
  signal?: AbortSignal,
  preserveVideoBorders = false,
): Promise<FrameSource | undefined> {
  throwIfAborted(signal);
  const frames: TimedANSIFrame[] = [];
  const source: VideoFrameSource = {
    kind: 'video',
    frames,
    durationSeconds: undefined,
  };

  let settleFirstFrame: ((hasFrame: boolean) => void) | undefined;
  let rejectFirstFrame: ((error: unknown) => void) | undefined;
  let firstFrameSettled = false;
  const firstFramePromise = new Promise<boolean>((resolve, reject) => {
    settleFirstFrame = resolve;
    rejectFirstFrame = reject;
  });

  const settleHasFirstFrame = (hasFrame: boolean): void => {
    if (firstFrameSettled) {
      return;
    }
    firstFrameSettled = true;
    settleFirstFrame?.(hasFrame);
  };

  const finish = (decoded: DecodedVideo | undefined): void => {
    source.durationSeconds = decoded?.durationSeconds ?? source.durationSeconds;
    source.framesPerSecond = decoded?.framesPerSecond ?? source.framesPerSecond;
  };
  const finishAllFrames = (decoded: DecodedVideo | undefined): void => {
    finish(decoded);
    const last = frames.at(-1);
    if (decoded === undefined || last === undefined) return;
    const step =
      source.framesPerSecond !== undefined ? 1 / source.framesPerSecond : last.seconds - (frames.at(-2)?.seconds ?? 0);
    source.endSeconds = last.seconds + step;
  };

  const appendFrame = (frame: { seconds: number; width: number; height: number; rgba: Uint8Array }): void => {
    throwIfAborted(signal);
    const sourceFrame = convertImageToSourceFrame(
      {
        width: frame.width,
        height: frame.height,
        data: frame.rgba,
        format: 'video',
      },
      mode,
      preserveVideoBorders,
    );
    frames.push({
      seconds: frame.seconds,
      frame: sourceFrame,
    });
  };

  if (!videoBGAStreaming) {
    const decoded = await decodeVideoFramesStream(
      videoPath,
      (frame) => {
        appendFrame(frame);
      },
      signal,
      {
        onReady: (info) => {
          source.durationSeconds = info.durationSeconds;
        },
      },
    );
    finishAllFrames(decoded);
    throwIfAborted(signal);
    return frames.length > 0 ? source : undefined;
  }

  void decodeVideoFramesStream(
    videoPath,
    (frame) => {
      appendFrame(frame);
      settleHasFirstFrame(true);
    },
    signal,
    {
      onReady: (info) => {
        source.durationSeconds = info.durationSeconds;
      },
      stopAfterFirstFrame: true,
    },
  )
    .then((decoded) => {
      finish(decoded);
      settleHasFirstFrame(frames.length > 0);
    })
    .catch((error) => {
      if (isAbortError(error)) {
        if (!firstFrameSettled) {
          firstFrameSettled = true;
          rejectFirstFrame?.(error);
        }
        return;
      }
      settleHasFirstFrame(false);
    });

  const hasFirstFrame = await firstFramePromise;
  throwIfAborted(signal);
  if (!hasFirstFrame) {
    return undefined;
  }

  let streamingStarted = false;
  source.ensureStreaming = () => {
    if (streamingStarted) {
      return;
    }
    streamingStarted = true;
    void (async () => {
      let skipFrameCount = frames.length;
      try {
        throwIfAborted(signal);
        const decoded = await decodeVideoFramesToSourceFramesInWorker(
          videoPath,
          mode,
          (frame) => {
            if (skipFrameCount > 0) {
              skipFrameCount -= 1;
              return;
            }
            frames.push({
              seconds: frame.seconds,
              frame: {
                width: frame.width,
                height: frame.height,
                rgb: frame.rgb,
                opaqueMask: frame.opaqueMask,
                ...(frame.alpha ? { alpha: frame.alpha } : {}),
              },
            });
          },
          signal,
          {
            preserveVideoBorders,
            onReady: (info) => {
              source.durationSeconds = info.durationSeconds;
            },
          },
        );
        finishAllFrames(decoded);
      } catch (error) {
        if (isAbortError(error)) {
          return;
        }
      }
    })();
  };

  return source;
}

export async function loadTerminalImageSourceFrame(
  folder: ChartFolder,
  mediaPath: string,
  signal?: AbortSignal,
): Promise<FrameSource | undefined> {
  throwIfAborted(signal);
  const resolved = await resolveMediaPath(folder, mediaPath, signal);
  if (!resolved) {
    return undefined;
  }
  const imageFrame = await loadImageAsSourceFrame(resolved, 'base', signal);
  if (imageFrame) {
    return createStaticFrameSource(imageFrame);
  }
  return loadVideoAsFrameSource(resolved, 'base', true, signal);
}

/**
 * The image or video a chart names, found as every host finds it (`resolveChartBGAKey`). When there is none, a video or
 * image of the same name stands in for it, whatever kind of file the chart names: beatoraja also looks for a missing
 * image among the videos.
 */
export async function resolveMediaPath(
  folder: ChartFolder,
  mediaPath: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const accepts = (path: string): boolean => READABLE_IMAGE.test(path) || isChartVideoPath(path);
  const stem = mediaPath.slice(0, mediaPath.length - extname(mediaPath).length);
  for (const name of new Set([mediaPath, `${stem}.bmp`, `${stem}.mp4`])) {
    const path = await folder.findBGA(name, { accepts, signal });
    if (path !== undefined) return path;
  }
  return undefined;
}
