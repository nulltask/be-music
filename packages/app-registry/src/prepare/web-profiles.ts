import type { Rights } from '@be-music/registry-schema';
import { CONVERSIONS_IN_FLIGHT } from '../convert/converter.ts';
import {
  inputExtensionOf,
  MAX_CONVERSION_INPUT_BYTES,
  WEB_OPUS_RECIPE,
  WEB_PNG_RECIPE,
  WEB_VP9_RECIPE,
  type ConversionRecipe,
} from '../convert/recipes.ts';
import { bmpBitsPerPixel, soundDurationMs } from '../convert/source-probe.ts';
import { noProgress, type ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { EXWAV_FREQUENCY_FEATURE, type ScanReport } from '../scan/analyze.ts';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { derivedKey } from './bemuse-run.ts';
import { defaultProfilePlan, PASSTHROUGH_RECIPE, type DeliveredFile, type ProfilePlan } from './manifest.ts';

/**
 * The shortest sound converted to Opus. A stream that fits one Opus packet came back longer than its source in one
 * browser measured (docs/registry-spec.md section 5.3), and a sound this short saves little.
 */
export const WEB_SOUND_MIN_MS = 50;

/** Sounds stored without loss, which the Opus recipe converts; a sound already lossy stays as it is. */
const LOSSLESS_SOUND_EXTENSIONS = new Set(['wav', 'flac']);

/** BMP depths that hold no alpha and that every decoder reads to the same pixels. */
const CONVERTED_BMP_DEPTHS = new Set([1, 4, 8, 24]);

/** The recipe a source file's extension names, before its bytes are read. */
function recipeOfExtension(path: string): ConversionRecipe | undefined {
  const extension = inputExtensionOf(path);
  if (LOSSLESS_SOUND_EXTENSIONS.has(extension)) return WEB_OPUS_RECIPE;
  return extension === 'bmp' ? WEB_PNG_RECIPE : undefined;
}

/**
 * The web recipe that converts a source file, if any (section 5.3): Opus for a WAV or FLAC sound at least
 * `WEB_SOUND_MIN_MS` long, PNG for a BMP without alpha. A file whose header does not say so is left as it is.
 */
export function webRecipeFor(path: string, bytes: Uint8Array): ConversionRecipe | undefined {
  const recipe = recipeOfExtension(path);
  if (recipe === WEB_OPUS_RECIPE) return (soundDurationMs(bytes) ?? 0) >= WEB_SOUND_MIN_MS ? recipe : undefined;
  if (recipe === WEB_PNG_RECIPE) return CONVERTED_BMP_DEPTHS.has(bmpBitsPerPixel(bytes) ?? 0) ? recipe : undefined;
  return undefined;
}

/** Why a file a recipe's extension names is delivered as it is. */
export type KeptReason = 'not-convertible' | 'conversion-failed' | 'not-smaller';

/** What `derived/<recipe>/<source SHA-256>` holds for a web recipe: where the result is, or why there is none. */
export type DerivedPointer = { sha256: string; size: number } | { kept: KeptReason };

/** The converted files of a draft, by the source's SHA-256. */
export interface WebConversions {
  sounds: Map<string, DeliveredFile>;
  images: Map<string, DeliveredFile>;
  /** Files a recipe's extension names that are delivered as they are. */
  kept: number;
  /** The bytes of the converted sources, and of what they became. */
  sourceBytes: number;
  convertedBytes: number;
}

/**
 * Converts the assets of a draft for the web (docs/registry-spec.md section 5.3): lossless sounds to Ogg Opus and BMP
 * images to PNG, in the Container. A result is stored as a blob under its own SHA-256 and remembered by recipe and
 * source (`derived/…`), as is a file that stays as it is, so a rerun converts only what is left. A file is kept as it
 * is when its header does not fit the recipe, when FFmpeg cannot read it, or when the result is no smaller. No sound
 * is converted when a chart plays one at an `#EXWAV` frequency: the player pitches it against the file's sample rate,
 * which Opus does not keep. Returns undefined when the rights do not allow derivatives or no Container is configured.
 */
export async function convertWebAssets(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    report: ScanReport;
    assetPaths: readonly string[];
    rights: Rights;
    blobKey: (sha256: string) => string;
    progress?: ProgressReporter;
  },
): Promise<WebConversions | undefined> {
  const converter = runner.converter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const artifacts = runner.env.ARTIFACTS;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  const result: WebConversions = { sounds: new Map(), images: new Map(), kept: 0, sourceBytes: 0, convertedBytes: 0 };
  const queue: { path: string; sha256: string; size: number; recipe: ConversionRecipe }[] = [];
  const queued = new Set<string>();
  const keepSounds = input.report.charts.some((chart) => chart.features.includes(EXWAV_FREQUENCY_FEATURE));
  for (const path of input.assetPaths) {
    const file = files.get(path);
    const recipe = recipeOfExtension(path);
    if (file === undefined || recipe === undefined || queued.has(file.sha256)) continue;
    queued.add(file.sha256);
    if (file.size > MAX_CONVERSION_INPUT_BYTES || (keepSounds && recipe === WEB_OPUS_RECIPE)) result.kept += 1;
    else queue.push({ path, sha256: file.sha256, size: file.size, recipe });
  }
  const keepLease = leaseKeeper(runner, job);
  const convertOne = async (item: (typeof queue)[number]): Promise<DerivedPointer> => {
    const key = derivedKey(item.recipe.recipeId, item.sha256);
    const stored = await artifacts.get(key);
    if (stored !== null) {
      const pointer = (await stored.json()) as DerivedPointer;
      // A converted blob no release holds may have been collected since: convert it again.
      if ('kept' in pointer || (await artifacts.head(input.blobKey(pointer.sha256))) !== null) return pointer;
    }
    const source = await artifacts.get(input.blobKey(item.sha256));
    if (source === null) throw new Error(`The blob ${item.sha256} is missing from the artifacts.`);
    const bytes = new Uint8Array(await source.arrayBuffer());
    let pointer: DerivedPointer;
    if (webRecipeFor(item.path, bytes) === undefined) {
      pointer = { kept: 'not-convertible' };
    } else {
      let output: Uint8Array | undefined;
      try {
        output = await converter.convert(item.recipe.recipeId, inputExtensionOf(item.path), bytes);
      } catch (error) {
        // FFmpeg refusing the file is final; anything else (a Container that did not answer) is tried again.
        if (!(error instanceof Error) || !error.message.includes('ffmpeg exited with')) throw error;
      }
      if (output === undefined) {
        pointer = { kept: 'conversion-failed' };
      } else if (output.length === 0 || output.length >= bytes.length) {
        pointer = { kept: 'not-smaller' };
      } else {
        const sha256 = await sha256HexAsync(output);
        if ((await artifacts.head(input.blobKey(sha256))) === null) {
          await artifacts.put(input.blobKey(sha256), output, {
            sha256,
            httpMetadata: { contentType: item.recipe.mediaType },
          });
        }
        pointer = { sha256, size: output.length };
      }
    }
    await artifacts.put(key, JSON.stringify(pointer), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
      customMetadata: { recipeId: item.recipe.recipeId, toolchain: item.recipe.toolchain },
    });
    return pointer;
  };
  // Two workers per Container instance (`CONVERSIONS_IN_FLIGHT`): the converter hands the calls to the instances in
  // turn.
  let next = 0;
  let converted = 0;
  const progress = input.progress ?? noProgress;
  const worker = async () => {
    while (next < queue.length) {
      const item = queue[next]!;
      next += 1;
      await keepLease();
      await progress('convert', converted, queue.length);
      const pointer = await convertOne(item);
      converted += 1;
      if ('kept' in pointer) {
        result.kept += 1;
        continue;
      }
      const delivered = { sha256: pointer.sha256, size: pointer.size, mediaType: item.recipe.mediaType };
      (item.recipe === WEB_OPUS_RECIPE ? result.sounds : result.images).set(item.sha256, delivered);
      result.sourceBytes += item.size;
      result.convertedBytes += pointer.size;
    }
  };
  await Promise.all(Array.from({ length: CONVERSIONS_IN_FLIGHT }, worker));
  return result;
}

/**
 * The profiles of a prepared draft, in the order a player tries them (section 4.5):
 *
 * - `native-web-opus`, when a sound was converted: the sounds as Ogg Opus, the images as PNG and the videos as WebM.
 *   It needs `audio-opus`.
 * - `native-web`, when the originals may not be downloaded, or when no sound was converted: the original sounds,
 *   which every browser plays, the images as PNG, which lose nothing, and the videos as WebM.
 * - `native-original`, when the originals may be downloaded: every file as it was uploaded.
 *
 * So a profile with the original sounds always follows the Opus one, for a browser that does not decode Ogg Opus. A
 * converted video needs no capability: a browser that does not play WebM transcodes it as it would the original.
 */
export function planWebProfiles(
  rights: Pick<Rights, 'originalDownload'>,
  converted: Pick<WebConversions, 'sounds' | 'images'> | undefined,
  convertedVideos?: ReadonlyMap<string, DeliveredFile>,
): ProfilePlan[] {
  const sounds = converted?.sounds ?? new Map<string, DeliveredFile>();
  const images = converted?.images ?? new Map<string, DeliveredFile>();
  const videos = convertedVideos ?? new Map<string, DeliveredFile>();
  if (sounds.size === 0 && images.size === 0 && videos.size === 0) return [defaultProfilePlan(rights)];
  const png = { recipeId: WEB_PNG_RECIPE.recipeId, toolchain: WEB_PNG_RECIPE.toolchain };
  const vp9 = { recipeId: WEB_VP9_RECIPE.recipeId, toolchain: WEB_VP9_RECIPE.toolchain };
  // The recipes a profile uses beside the one its `conversion` names.
  const videoRecipe: Record<string, string> = videos.size === 0 ? {} : { videoRecipe: vp9.recipeId };
  const plans: ProfilePlan[] = [];
  if (sounds.size > 0) {
    plans.push({
      id: 'native-web-opus',
      kind: 'optimized',
      capabilities: ['audio-opus'],
      conversion: {
        recipeId: WEB_OPUS_RECIPE.recipeId,
        toolchain: WEB_OPUS_RECIPE.toolchain,
        parameters: {
          ...WEB_OPUS_RECIPE.parameters,
          ...(images.size === 0 ? {} : { imageRecipe: png.recipeId }),
          ...videoRecipe,
        },
      },
      converted: new Map([...sounds, ...images, ...videos]),
    });
  }
  if (!rights.originalDownload || sounds.size === 0) {
    plans.push({
      id: 'native-web',
      kind: 'optimized',
      conversion:
        images.size > 0
          ? { ...png, parameters: { ...WEB_PNG_RECIPE.parameters, ...videoRecipe } }
          : videos.size > 0
            ? { ...vp9, parameters: { ...WEB_VP9_RECIPE.parameters } }
            : { ...PASSTHROUGH_RECIPE, parameters: {} },
      converted: new Map([...images, ...videos]),
    });
  }
  if (rights.originalDownload) plans.push({ id: 'native-original', kind: 'original' });
  return plans;
}
