/**
 * The video a chart starts by itself: its `#VIDEOFILE`, under every image of the BGA, or its `#MOVIE`, in the place of the
 * still base images.
 */
import {
  needsVideoFrameRate,
  reduceVideoColors,
  resolveChartVideoFile,
  resolveVideoColorDepth,
  resolveVideoFilePlayback,
  resolveVideoFilePosition,
  type ChartFolder,
  type VideoFilePlayback,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { throwIfAborted } from '@be-music/shared-utils/core';
import { mapFrameSource, type FrameSource, type VideoFrameSource } from './bga-frame-source.ts';
import { loadVideoAsFrameSource, resolveMediaPath } from './bga-media.ts';

export interface ChartVideo {
  readonly source: FrameSource;
  readonly playback: VideoFilePlayback;
}

/** Loads the chart's own video, or `undefined` where it has none, or none that can be read. */
export async function loadChartVideo(
  chart: BeMusicJSON,
  options: { readonly folder: ChartFolder; readonly videoBGAStreaming?: boolean; readonly signal?: AbortSignal },
): Promise<ChartVideo | undefined> {
  const file = resolveChartVideoFile(chart);
  if (file === undefined) return undefined;
  const path = await resolveMediaPath(options.folder, file.path, options.signal);
  if (path === undefined) return undefined;
  const video = await loadVideoAsFrameSource(path, 'base', options.videoBGAStreaming, options.signal);
  throwIfAborted(options.signal);
  if (video?.kind !== 'video') return undefined;
  const depth = resolveVideoColorDepth(file.colorBits);
  return {
    source:
      depth === undefined
        ? video
        : mapFrameSource(video, (frame) => {
            const rgb = Uint8Array.from(frame.rgb);
            reduceVideoColors(rgb, depth, 3);
            return { ...frame, rgb };
          }),
    playback: resolveVideoFilePlayback(file, needsVideoFrameRate(file) ? video.framesPerSecond : undefined),
  };
}

/** Where the video stands `elapsedSeconds` into the chart. One that repeats does so once its last frame is decoded. */
export function chartVideoSeconds({ source, playback }: ChartVideo, elapsedSeconds: number): number {
  const end = (source as Partial<VideoFrameSource>).endSeconds;
  return resolveVideoFilePosition(playback, elapsedSeconds, end ?? Number.NaN);
}
