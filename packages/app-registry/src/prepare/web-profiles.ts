import type { Rights } from '@be-music/registry-schema';
import {
  inputExtensionOf,
  MAX_CONVERSION_INPUT_BYTES,
  WEB_OPUS_RECIPE,
  WEB_PNG_RECIPE,
  WEB_VP9_RECIPE,
  type ConversionRecipe,
} from '../convert/recipes.ts';
import { bmpBitsPerPixel, soundDurationMs } from '../convert/source-probe.ts';
import { R2_CONCURRENCY, type JobRunner } from '../jobs/runner.ts';
import { EXWAV_FREQUENCY_FEATURE, type ScanReport } from '../scan/analyze.ts';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { derivedPointerWriter, loadDerivedPointers, type DerivedPointer } from './derived.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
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

export type { DerivedPointer, KeptReason } from './derived.ts';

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

/** The web conversions of a preparation, which hands them the sources as it reads them. */
export interface WebConversionRun {
  /** How many sources are left to convert. */
  readonly total: number;
  /** Whether the source of this SHA-256 is to be converted: its bytes then go to `convert`. */
  wants(sha256: string): boolean;
  /** Converts a source and stores the result as a blob; returns the result when there is one. */
  convert(sha256: string, bytes: Uint8Array): Promise<{ sha256: string; bytes: Uint8Array } | undefined>;
  /** Records the last pointers and returns the conversions, once every source it wants was converted. */
  finish(): Promise<WebConversions>;
}

/**
 * Starts the web conversions of a draft's assets (docs/registry-spec.md section 5.3): lossless sounds to Ogg Opus and
 * BMP images to PNG, in the Container. A result is stored as a blob under its own SHA-256 and recorded by recipe and
 * source in `derived_files`, as is a file that stays as it is; the records of every source are read in one query, so a
 * rerun converts only what is left. A file is kept as it is when its header does not fit the recipe, when FFmpeg
 * cannot read it, or when the result is no smaller. No sound is converted when a chart plays one at an `#EXWAV`
 * frequency: the player pitches it against the file's sample rate, which Opus does not keep. Returns undefined when
 * the rights do not allow derivatives or no Container is configured. The caller decides how many conversions run at
 * once (`CONVERSIONS_IN_FLIGHT`); `r2` runs each R2 call.
 */
export async function startWebConversions(
  runner: JobRunner,
  input: {
    report: ScanReport;
    assetPaths: readonly string[];
    rights: Rights;
    blobKey: (sha256: string) => string;
    r2: <T>(task: () => Promise<T>) => Promise<T>;
  },
): Promise<WebConversionRun | undefined> {
  const converter = runner.converter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const { ARTIFACTS: artifacts, DB } = runner.env;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const files = new Map(input.report.files.map((file) => [file.path, file]));
  const result: WebConversions = { sounds: new Map(), images: new Map(), kept: 0, sourceBytes: 0, convertedBytes: 0 };
  const items = new Map<string, { path: string; sha256: string; size: number; recipe: ConversionRecipe }>();
  const seen = new Set<string>();
  const keepSounds = input.report.charts.some((chart) => chart.features.includes(EXWAV_FREQUENCY_FEATURE));
  for (const path of input.assetPaths) {
    const file = files.get(path);
    const recipe = recipeOfExtension(path);
    if (file === undefined || recipe === undefined || seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    if (file.size > MAX_CONVERSION_INPUT_BYTES || (keepSounds && recipe === WEB_OPUS_RECIPE)) result.kept += 1;
    else items.set(file.sha256, { path, sha256: file.sha256, size: file.size, recipe });
  }
  const record = (item: { sha256: string; size: number; recipe: ConversionRecipe }, pointer: DerivedPointer) => {
    if ('kept' in pointer) {
      result.kept += 1;
      return;
    }
    const delivered = { sha256: pointer.sha256, size: pointer.size, mediaType: item.recipe.mediaType };
    (item.recipe === WEB_OPUS_RECIPE ? result.sounds : result.images).set(item.sha256, delivered);
    result.sourceBytes += item.size;
    result.convertedBytes += pointer.size;
  };
  for (const recipe of [WEB_OPUS_RECIPE, WEB_PNG_RECIPE]) {
    const sources = [...items.values()].filter((item) => item.recipe === recipe).map((item) => item.sha256);
    const known = await loadDerivedPointers(DB, recipe.recipeId, sources);
    await runWithConcurrency([...known], R2_CONCURRENCY, async ([sha256, pointer]) => {
      // A converted blob no release holds may have been collected since: convert it again.
      if (!('kept' in pointer) && (await input.r2(() => artifacts.head(input.blobKey(pointer.sha256)))) === null) {
        return;
      }
      record(items.get(sha256)!, pointer);
      items.delete(sha256);
    });
  }
  const writer = derivedPointerWriter(DB, runner.now);
  return {
    total: items.size,
    wants: (sha256) => items.has(sha256),
    async convert(sha256, bytes) {
      const item = items.get(sha256);
      if (item === undefined) throw new Error(`The file ${sha256} is not converted for the web.`);
      let pointer: DerivedPointer;
      let output: Uint8Array | undefined;
      if (webRecipeFor(item.path, bytes) === undefined) {
        pointer = { kept: 'not-convertible' };
      } else {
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
          output = undefined;
        } else {
          const converted = output;
          const sha256Out = await sha256HexAsync(converted);
          await input.r2(() =>
            artifacts.put(input.blobKey(sha256Out), converted, {
              sha256: sha256Out,
              httpMetadata: { contentType: item.recipe.mediaType },
            }),
          );
          pointer = { sha256: sha256Out, size: converted.length };
        }
      }
      writer.add(item.recipe, sha256, pointer);
      record(item, pointer);
      return 'kept' in pointer || output === undefined ? undefined : { sha256: pointer.sha256, bytes: output };
    },
    async finish() {
      await writer.flush();
      return result;
    },
  };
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
