import { blobSize } from '../storage/blob-read.ts';
import type { Rights } from '@be-music/registry-schema';
import {
  VIDEO_CONVERTER_INSTANCES,
  VIDEO_POLL_MS,
  videoPollDelayMs,
  type VideoConverter,
  type VideoSize,
} from '../convert/converter.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import type { PreviewInputFile } from '../convert/preview-input.ts';
import { inputExtensionOf, MAX_VIDEO_INPUT_BYTES, WEB_VP9_RECIPE, type ConversionRecipe } from '../convert/recipes.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { derivedPointerWriter, loadDerivedPointers, type DerivedPointer } from './derived.ts';
import type { DeliveredFile } from './manifest.ts';

/**
 * The video formats converted for the web: the ones no browser plays as they are. An MP4, a WebM or a QuickTime file
 * is left alone, since a browser that plays its codec plays the file.
 */
const CONVERTED_VIDEO_EXTENSIONS = new Set(['mpg', 'mpeg', 'm1v', 'm2v', 'avi', 'wmv']);

/** Whether the web profiles deliver a file of this path as a converted video. */
export function isWebVideoSource(path: string): boolean {
  return CONVERTED_VIDEO_EXTENSIONS.has(inputExtensionOf(path));
}

/** The video formats a BGA may come in (`scan/analyze.ts`): a chart's video may be uploaded in several of them. */
const BGA_VIDEO_EXTENSIONS = new Set([...CONVERTED_VIDEO_EXTENSIONS, 'mp4', 'm4v', 'webm', 'mov', 'mkv']);

/** Whether a file of this path is a BGA video, which may stand in for another of its name. */
export function isBGAVideoSource(path: string): boolean {
  return BGA_VIDEO_EXTENSIONS.has(inputExtensionOf(path));
}

/** What the files of one video share: the path without its extension, lower-cased. */
function videoStemOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return (dot > path.lastIndexOf('/') ? path.slice(0, dot) : path).toLowerCase();
}

/**
 * The files of the video a chart names, in the order a tie goes: the named files first, then the other BGA videos of
 * the same folder and name in another extension (`bga.mpg`, `bga.wmv`, `BGA.mp4`), by path. A file is listed once.
 */
export function videoCandidates<T extends { path: string; sha256: string }>(
  named: readonly T[],
  files: readonly T[],
): T[] {
  const stems = new Set(named.map((file) => videoStemOf(file.path)));
  const others = files
    .filter((file) => isBGAVideoSource(file.path) && stems.has(videoStemOf(file.path)))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const listed = new Map<string, T>();
  for (const file of [...named, ...others]) if (!listed.has(file.sha256)) listed.set(file.sha256, file);
  return [...listed.values()];
}

/**
 * The candidate to convert: the one of the largest frame (width × height), the earlier one on a tie, so the file the
 * chart names wins over another of the same size. A candidate whose size is not known is passed over; undefined when
 * no size is known.
 */
export function pickVideoSource<T extends { frame?: VideoSize }>(candidates: readonly T[]): T | undefined {
  const area = (candidate: T) => candidate.frame!.width * candidate.frame!.height;
  let best: T | undefined;
  for (const candidate of candidates) {
    if (candidate.frame !== undefined && (best === undefined || area(candidate) > area(best))) best = candidate;
  }
  return best;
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
 * Converts the BGA videos of a draft for the browser profile (docs/registry-spec.md section 5.3): MPEG, AVI and WMV
 * files to VP9 in WebM, in the video Container. Where a video is uploaded in several formats (`bga.mpg` beside
 * `bga.mp4`), the Container measures each and the one of the largest frame is converted, whatever its format, and
 * delivered under the path the chart names; on a tie the file the chart names wins. The Container reads the source from storage and stores the result itself, so a
 * video never passes through this Worker; this job starts the conversion and looks at it until it has ended, which a
 * rerun of the job picks up where it was. A result is recorded by recipe and source (`derived_files`), as is a video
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
  if (runner.env.ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  const result: WebVideoConversions = { videos: new Map(), kept: 0, sourceBytes: 0, convertedBytes: 0 };
  // The videos the charts name, grouped by the files that may stand in for each other.
  const named = new Map<string, ScanReport['files'][number][]>();
  for (const path of input.assetPaths) {
    const file = files.get(path);
    if (file === undefined || !isBGAVideoSource(path)) continue;
    const group = named.get(videoStemOf(path)) ?? [];
    if (!group.some((other) => other.sha256 === file.sha256)) group.push(file);
    named.set(videoStemOf(path), group);
  }
  // Each video converted, with the named files it is delivered for.
  const queue: { path: string; sha256: string; size: number; targets: Set<string> }[] = [];
  await runWithConcurrency([...named.values()], VIDEO_CONVERTER_INSTANCES, async (group) => {
    const candidates = videoCandidates(group, input.report.files).filter((file) => file.size <= MAX_VIDEO_INPUT_BYTES);
    let source: (typeof candidates)[number] | undefined;
    if (candidates.length > 1) {
      // Several files of one video: the one of the largest frame is converted, even an MP4 or a WebM.
      const measured = [];
      for (const candidate of candidates) {
        const frame = await converter.probe({
          inputExtension: inputExtensionOf(candidate.path),
          sourceSha256: candidate.sha256,
          sourceKey: input.blobKey(candidate.sha256),
        });
        measured.push({ ...candidate, ...(frame === undefined ? {} : { frame }) });
      }
      source = pickVideoSource(measured);
    }
    // One file, or none measured: a named video of a format no browser plays.
    source ??= candidates.find((file) => group.includes(file) && isWebVideoSource(file.path));
    if (source === undefined) {
      result.kept += group.filter((file) => isWebVideoSource(file.path)).length;
      return;
    }
    const targets = new Set(group.map((file) => file.sha256));
    const same = queue.find((item) => item.sha256 === source.sha256);
    if (same === undefined) queue.push({ path: source.path, sha256: source.sha256, size: source.size, targets });
    else for (const target of targets) same.targets.add(target);
  });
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
    const pointer = await runDetachedConversion(runner, converter, {
      recipe,
      path: item.path,
      sha256: item.sha256,
      blobKey: input.blobKey,
      keepLease,
      onRunning: (fraction) => {
        running.set(item.sha256, fraction ?? 0);
        return report();
      },
    });
    running.delete(item.sha256);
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
      for (const target of item.targets) {
        result.videos.set(target, { sha256: pointer.sha256, size: pointer.size, mediaType: recipe.mediaType });
      }
      result.sourceBytes += item.size;
      result.convertedBytes += pointer.size;
    }
  };
  await Promise.all(Array.from({ length: VIDEO_CONVERTER_INSTANCES }, worker));
  return result;
}

/**
 * Runs one conversion in the video Container to its end and records it by recipe and source, or by `conversionKey`
 * where one is given (`derived_files`): the
 * first call sends the source and starts the recipe, the later ones look whether it ended, `onRunning` hearing how far
 * it is between them. A result recorded before is taken as it is, unless its blob is gone. A conversion that failed
 * is recorded as kept. Shared by the videos, the SoundFonts (`web-sound-fonts.ts`) and the preview
 * (`release-preview.ts`).
 */
export async function runDetachedConversion(
  runner: JobRunner,
  converter: VideoConverter,
  input: {
    recipe: ConversionRecipe;
    path: string;
    sha256: string;
    /**
     * What the conversion is recorded and run under, where it is not the source's SHA-256: a SoundFont trimmed to
     * `soundFontNotes` (`soundFontConversionKey`), or a preview (`previewConversionKey`).
     */
    conversionKey?: string;
    /** What a trimmed SoundFont keeps playing (`VideoConversionRequest.soundFontNotes`). */
    soundFontNotes?: readonly string[];
    /** What a preview is rendered from (`VideoConversionRequest.previewFiles`). */
    previewFiles?: readonly PreviewInputFile[];
    blobKey: (sha256: string) => string;
    keepLease: () => Promise<void>;
    onRunning?: (fraction: number | undefined) => Promise<void>;
  },
): Promise<DerivedPointer> {
  const { recipe, sha256 } = input;
  const key = input.conversionKey ?? sha256;
  const artifacts = runner.env.ARTIFACTS;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const stored = (await loadDerivedPointers(runner.env.DB, recipe.recipeId, [key])).get(key);
  // A converted blob no release holds may have been collected since: convert it again.
  if (
    stored !== undefined &&
    ('kept' in stored || (await blobSize(artifacts, input.blobKey(stored.sha256))) === stored.size)
  ) {
    return stored;
  }
  const pollMs = converter.pollMs ?? VIDEO_POLL_MS;
  let pointer: DerivedPointer;
  for (let look = 1; ; look += 1) {
    await input.keepLease();
    const conversion = await converter.advance({
      recipeId: recipe.recipeId,
      inputExtension: inputExtensionOf(input.path),
      sourceSha256: sha256,
      sourceKey: input.blobKey(sha256),
      outputKeyPrefix: input.blobKey(''),
      ...(input.conversionKey === undefined ? {} : { conversionKey: input.conversionKey }),
      ...(input.soundFontNotes === undefined ? {} : { soundFontNotes: [...input.soundFontNotes] }),
      ...(input.previewFiles === undefined ? {} : { previewFiles: [...input.previewFiles] }),
    });
    if (conversion.state === 'done') {
      pointer = { sha256: conversion.sha256, size: conversion.size };
      break;
    }
    if (conversion.state === 'failed') {
      pointer = { kept: 'conversion-failed' };
      break;
    }
    await input.onRunning?.(conversion.fraction);
    await new Promise((resolve) => setTimeout(resolve, videoPollDelayMs(look, pollMs)));
  }
  const writer = derivedPointerWriter(runner.env.DB, runner.now);
  writer.add(recipe, key, pointer);
  await writer.flush();
  return pointer;
}
