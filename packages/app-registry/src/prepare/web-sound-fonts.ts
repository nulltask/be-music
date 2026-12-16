import type { Rights } from '@be-music/registry-schema';
import { MAX_SOUND_FONT_INPUT_BYTES, SOUND_FONT_SFE_RECIPE } from '../convert/recipes.ts';
import { VIDEO_CONVERTER_INSTANCES } from '../convert/converter.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { derivedPointerWriter, type DerivedPointer } from './derived.ts';
import type { DeliveredFile } from './manifest.ts';
import { runDetachedConversion } from './web-videos.ts';

/** A SoundFont the charts delivered name: its first path and its file. */
export interface SoundFontSource {
  path: string;
  sha256: string;
  size: number;
}

/**
 * The SoundFonts `.bmd` charts name (`ScanChart.soundFontPath`) among the paths a release delivers, once each by
 * SHA-256, in path order.
 */
export function soundFontSources(report: Pick<ScanReport, 'charts' | 'files'>, assetPaths: Iterable<string>) {
  const delivered = new Set(assetPaths);
  const files = new Map(report.files.map((file) => [file.path, file]));
  const sources = new Map<string, SoundFontSource>();
  const paths = [...new Set(report.charts.flatMap((chart) => chart.soundFontPath ?? []))].sort();
  for (const path of paths) {
    const file = files.get(path);
    if (file === undefined || !delivered.has(path) || sources.has(file.sha256)) continue;
    sources.set(file.sha256, { path, sha256: file.sha256, size: file.size });
  }
  return [...sources.values()];
}

/** The compressed SoundFonts of a draft, by the source's SHA-256. */
export interface WebSoundFontConversions {
  soundFonts: Map<string, DeliveredFile>;
  /** Fonts delivered as they are: too large, refused, or no smaller compressed. */
  kept: number;
  /** The bytes of the compressed sources, and of what they became. */
  sourceBytes: number;
  convertedBytes: number;
}

/**
 * Compresses the SoundFonts `.bmd` charts name for the browser profile (docs/registry-spec.md section 5.3): each is
 * rewritten as an SFe bank of Ogg Vorbis samples in the video Container, the way Be-Music's default font is built
 * (`SOUND_FONT_SFE_RECIPE`). The result is delivered under the path the chart names, so the player reads it as the
 * chart's own font. A font is delivered as it is when it is larger than `MAX_SOUND_FONT_INPUT_BYTES`, when the
 * conversion fails, or when the result is no smaller, as when every sample was compressed already. A result is
 * recorded by recipe and source (`derived_files`), so a rerun or another draft with the same font reuses it. Returns
 * undefined when the rights do not allow derivatives or no video Container is configured.
 */
export async function convertWebSoundFonts(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    sources: readonly SoundFontSource[];
    rights: Pick<Rights, 'derivatives'>;
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
  },
): Promise<WebSoundFontConversions | undefined> {
  const converter = runner.videoConverter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const recipe = SOUND_FONT_SFE_RECIPE;
  const result: WebSoundFontConversions = { soundFonts: new Map(), kept: 0, sourceBytes: 0, convertedBytes: 0 };
  const queue = input.sources.filter((source) => source.size <= MAX_SOUND_FONT_INPUT_BYTES);
  result.kept += input.sources.length - queue.length;
  const progress = input.progress ?? noProgress;
  const keepLease = leaseKeeper(runner, job);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const source = queue[next]!;
      next += 1;
      await progress('soundfont', done, queue.length);
      let pointer: DerivedPointer = await runDetachedConversion(runner, converter, {
        recipe,
        path: source.path,
        sha256: source.sha256,
        blobKey: input.blobKey,
        keepLease,
      });
      // A font whose samples were compressed already comes back about as large: the upload is delivered instead.
      if (!('kept' in pointer) && pointer.size >= source.size) {
        pointer = { kept: 'not-smaller' };
        const writer = derivedPointerWriter(runner.env.DB, runner.now);
        writer.add(recipe, source.sha256, pointer);
        await writer.flush();
      }
      done += 1;
      if ('kept' in pointer) {
        result.kept += 1;
        continue;
      }
      result.soundFonts.set(source.sha256, { sha256: pointer.sha256, size: pointer.size, mediaType: recipe.mediaType });
      result.sourceBytes += source.size;
      result.convertedBytes += pointer.size;
    }
  };
  await Promise.all(Array.from({ length: VIDEO_CONVERTER_INSTANCES }, worker));
  await progress('soundfont', done, queue.length);
  return result;
}
