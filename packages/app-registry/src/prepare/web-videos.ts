import type { Rights } from '@be-music/registry-schema';
import { VIDEO_CONVERTER_INSTANCES, VIDEO_POLL_MS } from '../convert/converter.ts';
import { inputExtensionOf, MAX_VIDEO_INPUT_BYTES, WEB_VP9_RECIPE } from '../convert/recipes.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { derivedKey } from './bemuse-run.ts';
import type { DeliveredFile } from './manifest.ts';
import type { DerivedPointer } from './web-profiles.ts';

/**
 * The video formats converted for the web: the ones no browser plays as they are. An MP4, a WebM or a QuickTime file
 * is left alone, since a browser that plays its codec plays the file.
 */
const CONVERTED_VIDEO_EXTENSIONS = new Set(['mpg', 'mpeg', 'm1v', 'm2v', 'avi', 'wmv']);

/** Whether the web profiles deliver a file of this path as a converted video. */
export function isWebVideoSource(path: string): boolean {
  return CONVERTED_VIDEO_EXTENSIONS.has(inputExtensionOf(path));
}

/** The converted videos of a draft, by the source's SHA-256. */
export interface WebVideoConversions {
  videos: Map<string, DeliveredFile>;
  /** Videos of a converted format that are delivered as they are. */
  kept: number;
  /** The bytes of the converted sources, and of what they became. */
  sourceBytes: number;
  convertedBytes: number;
}

/**
 * Converts the BGA videos of a draft for the web (docs/registry-spec.md section 5.3): MPEG, AVI and WMV files to VP9
 * in WebM, in the video Container. The Container reads the source from storage and stores the result itself, so a
 * video never passes through this Worker; this job starts the conversion and looks at it until it has ended, which a
 * rerun of the job picks up where it was. A result is remembered by recipe and source (`derived/…`), as is a video
 * FFmpeg could not convert, which stays as it is. Unlike a sound or an image, a result is delivered even when it is
 * no smaller: it is converted to be played, not to be small. Returns undefined when the rights do not allow
 * derivatives or no video Container is configured.
 */
export async function convertWebVideos(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
    assetPaths: readonly string[];
    rights: Rights;
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
  },
): Promise<WebVideoConversions | undefined> {
  const converter = runner.videoConverter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const artifacts = runner.env.ARTIFACTS;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const pollMs = converter.pollMs ?? VIDEO_POLL_MS;
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  const result: WebVideoConversions = { videos: new Map(), kept: 0, sourceBytes: 0, convertedBytes: 0 };
  const queue: { path: string; sha256: string; size: number }[] = [];
  const queued = new Set<string>();
  for (const path of input.assetPaths) {
    const file = files.get(path);
    if (file === undefined || !isWebVideoSource(path) || queued.has(file.sha256)) continue;
    queued.add(file.sha256);
    if (file.size > MAX_VIDEO_INPUT_BYTES) result.kept += 1;
    else queue.push({ path, sha256: file.sha256, size: file.size });
  }
  const recipe = WEB_VP9_RECIPE;
  // The videos that ended, and how far each running one is: a job with one video still shows it moving.
  let converted = 0;
  const running = new Map<string, number>();
  const progress = input.progress ?? noProgress;
  const report = () => {
    const partial = [...running.values()].reduce((sum, fraction) => sum + fraction, 0);
    return progress('video', Math.round((converted + partial) * 100) / 100, queue.length);
  };
  const keepLease = leaseKeeper(runner, job);
  const convertOne = async (item: (typeof queue)[number]): Promise<DerivedPointer> => {
    const key = derivedKey(recipe.recipeId, item.sha256);
    const stored = await artifacts.get(key);
    if (stored !== null) {
      const pointer = (await stored.json()) as DerivedPointer;
      // A converted blob no release holds may have been collected since: convert it again.
      if ('kept' in pointer || (await artifacts.head(input.blobKey(pointer.sha256))) !== null) return pointer;
    }
    let pointer: DerivedPointer;
    for (;;) {
      await keepLease();
      const conversion = await converter.advance({
        recipeId: recipe.recipeId,
        inputExtension: inputExtensionOf(item.path),
        sourceSha256: item.sha256,
        sourceKey: input.blobKey(item.sha256),
        outputKeyPrefix: input.blobKey(''),
      });
      if (conversion.state === 'done') {
        pointer = { sha256: conversion.sha256, size: conversion.size };
        break;
      }
      if (conversion.state === 'failed') {
        pointer = { kept: 'conversion-failed' };
        break;
      }
      running.set(item.sha256, conversion.fraction ?? 0);
      await report();
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    running.delete(item.sha256);
    await artifacts.put(key, JSON.stringify(pointer), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
      customMetadata: { recipeId: recipe.recipeId, toolchain: recipe.toolchain },
    });
    return pointer;
  };
  // One worker per Container instance; a video always goes to the instance its hash picks.
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const item = queue[next]!;
      next += 1;
      await report();
      const pointer = await convertOne(item);
      converted += 1;
      if ('kept' in pointer) {
        result.kept += 1;
        continue;
      }
      result.videos.set(item.sha256, { sha256: pointer.sha256, size: pointer.size, mediaType: recipe.mediaType });
      result.sourceBytes += item.size;
      result.convertedBytes += pointer.size;
    }
  };
  await Promise.all(Array.from({ length: VIDEO_CONVERTER_INSTANCES }, worker));
  return result;
}
