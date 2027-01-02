import type { Rights } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import type { VideoConverter } from '../convert/converter.ts';
import { inputExtensionOf, MAX_PREVIEW_INPUT_BYTES, PREVIEW_OGG_RECIPE } from '../convert/recipes.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import type { ScanChart, ScanReport } from '../scan/analyze.ts';
import type { DeliveredFile } from './manifest.ts';
import { runDetachedConversion } from './web-videos.ts';

type SourceFile = Pick<ScanReport['files'][number], 'path' | 'sha256' | 'size'>;

/** What a release's preview is rendered from: a chart, and the sounds and SoundFont it plays, by path. */
export interface PreviewSource {
  chart: SourceFile;
  sounds: SourceFile[];
}

/** Bytes a second of decoded sound takes in memory for each byte of a compressed one, at a low bitrate. */
const DECODED_BYTES_PER_COMPRESSED_BYTE = 24;
/** The most decoded sound a preview is rendered from: the video Container has 6 GiB, and the song takes its share. */
const MAX_DECODED_COMPRESSED_BYTES = 3 * 1024 * 1024 * 1024;

const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The charts a preview can be rendered from, the best one first. */
function previewCharts(charts: readonly ScanChart[]): ScanChart[] {
  // 1 for a chart that is only taken when there is no other.
  const drawn = (chart: ScanChart) => (chart.features.includes('random') ? 1 : 0);
  const fontless = (chart: ScanChart) => (chart.format === 'bmd' && chart.soundFontPath === undefined ? 1 : 0);
  return charts
    .filter((chart) => chart.resolutionComplete)
    .sort(
      (a, b) =>
        a.missingAudio.length - b.missingAudio.length ||
        fontless(a) - fontless(b) ||
        drawn(a) - drawn(b) ||
        (b.stats?.notes ?? 0) - (a.stats?.notes ?? 0) ||
        byCode(a.path, b.path),
    );
}

/**
 * What the preview of a release is rendered from (docs/registry-spec.md section 5.3.4): of the delivered charts, the
 * one that misses the fewest sounds, then one without `#RANDOM` before one with it, then the one with the most notes, then the first path. A `.bmd`
 * chart that names no SoundFont of the draft comes last, since the Container has no other font. Undefined when the
 * chart names no sound, or its files are larger than the Container renders.
 */
export function previewSource(report: Pick<ScanReport, 'charts' | 'files'>): PreviewSource | undefined {
  const [picked] = previewCharts(report.charts);
  const files = new Map(report.files.map((file) => [file.path, file]));
  const chart = picked === undefined ? undefined : files.get(picked.path);
  if (picked === undefined || chart === undefined) return undefined;
  // A `#MIDIFILE` is not in a preview (`withResolvedSounds`), nor is the font only it plays.
  const soundFontPath = picked.format === 'bmd' ? picked.soundFontPath : undefined;
  const sounds = [...new Set(picked.assetRefs)]
    .flatMap((path) => files.get(path) ?? [])
    .filter((file) => file.role === 'audio' || file.path === soundFontPath)
    .sort((a, b) => byCode(a.path, b.path));
  if (sounds.length === 0) return undefined;
  const bytes = [chart, ...sounds].reduce((total, file) => total + file.size, 0);
  const compressed = sounds
    .filter((file) => file.path !== soundFontPath && inputExtensionOf(file.path) !== 'wav')
    .reduce((total, file) => total + file.size, 0);
  if (bytes > MAX_PREVIEW_INPUT_BYTES) return undefined;
  if (compressed * DECODED_BYTES_PER_COMPRESSED_BYTE > MAX_DECODED_COMPRESSED_BYTES) return undefined;
  const plain = ({ path, sha256, size }: SourceFile): SourceFile => ({ path, sha256, size });
  return { chart: plain(chart), sounds: sounds.map(plain) };
}

/**
 * What a preview is recorded and run under: the SHA-256 of the path and SHA-256 of the chart and of every sound, since
 * another sound under the same name, or another name, makes another preview of the same chart.
 */
export function previewConversionKey(source: PreviewSource): string {
  const lines = [source.chart, ...source.sounds].map((file) => `${file.sha256} ${file.path}`);
  return sha256HexOfBytes(new TextEncoder().encode(lines.join('\n')));
}

/** Attempts at one call to the video Container before the release goes on without a preview. */
const CONVERTER_ATTEMPTS = 3;
/** How long the video Container has for a preview, with the time it takes to start and to read the sounds. */
const PREVIEW_WAIT_MS = 20 * 60 * 1000;

/** The video Container did not get to say whether the preview can be made. */
class PreviewUnavailable extends Error {}

/**
 * `converter` for a job that can do without its result: a call that fails is tried again a few times, and then, or
 * once the conversion has run for `PREVIEW_WAIT_MS`, it fails with `PreviewUnavailable`.
 */
function patientConverter(converter: VideoConverter, now: () => number): VideoConverter {
  const deadline = now() + PREVIEW_WAIT_MS;
  const pause = Math.min(converter.pollMs ?? 1000, 1000);
  return {
    ...(converter.pollMs === undefined ? {} : { pollMs: converter.pollMs }),
    probe: (request) => converter.probe(request),
    async advance(request) {
      for (let attempt = 1; ; attempt += 1) {
        if (now() > deadline) throw new PreviewUnavailable('The preview took too long.');
        try {
          return await converter.advance(request);
        } catch (error) {
          if (attempt >= CONVERTER_ATTEMPTS) {
            throw new PreviewUnavailable(error instanceof Error ? error.message : String(error), { cause: error });
          }
          await new Promise((resolve) => setTimeout(resolve, pause * attempt));
        }
      }
    },
  };
}

/**
 * Makes the preview of a release whose charts name none (docs/registry-spec.md section 5.3.4): the video Container
 * renders a chart with its sounds and keeps its loudest 30 seconds as Ogg Vorbis (`PREVIEW_OGG_RECIPE`). The result is
 * recorded by recipe and `previewConversionKey` (`derived_files`), as is a chart that could not be rendered, so a
 * rerun does neither again. A preview is a convenience: when there is none to make, or the Container cannot be
 * reached, the release goes on without one, and in the latter case the next preparation tries again. Returns undefined
 * then, and when the rights do not allow derivatives or no video Container is configured.
 */
export async function generateReleasePreview(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: Pick<ScanReport, 'charts' | 'files'>;
    rights: Pick<Rights, 'derivatives'>;
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
  },
): Promise<DeliveredFile | undefined> {
  const converter = runner.videoConverter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const source = previewSource(input.report);
  if (source === undefined) return undefined;
  const recipe = PREVIEW_OGG_RECIPE;
  const progress = input.progress ?? noProgress;
  await progress('preview', 0, 1);
  try {
    const pointer = await runDetachedConversion(runner, patientConverter(converter, runner.now), {
      recipe,
      path: source.chart.path,
      sha256: source.chart.sha256,
      conversionKey: previewConversionKey(source),
      previewFiles: [source.chart, ...source.sounds].map(({ path, sha256, size }) => ({
        path,
        key: input.blobKey(sha256),
        size,
      })),
      blobKey: input.blobKey,
      keepLease: leaseKeeper(runner, job),
    });
    if ('kept' in pointer) return undefined;
    return { sha256: pointer.sha256, size: pointer.size, mediaType: recipe.mediaType };
  } catch (error) {
    if (!(error instanceof PreviewUnavailable)) throw error;
    console.warn(`The preview of draft ${job.draft_id} was not made: ${error.message}`);
    return undefined;
  } finally {
    await progress('preview', 1, 1);
  }
}
