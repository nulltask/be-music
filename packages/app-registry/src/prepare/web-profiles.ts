import { blobSize } from '../storage/blob-read.ts';
import type { Rights } from '@be-music/registry-schema';
import { isConversionRefusal } from '../convert/failures.ts';
import {
  BEMUSE_OGG_RECIPE,
  inputExtensionOf,
  MAX_CONVERSION_INPUT_BYTES,
  WEB_OPUS_RECIPE,
  WEB_PNG_RECIPE,
  WEB_WEBP_RECIPE,
  WEB_VP9_RECIPE,
  SOUND_FONT_SFE_RECIPE,
  type ConversionRecipe,
} from '../convert/recipes.ts';
import { bmpBitsPerPixel, soundDurationMs } from '../convert/source-probe.ts';
import { R2_CONCURRENCY, type JobRunner } from '../jobs/runner.ts';
import { RELAY_FILE_MAX_BYTES, type RelayedStore } from '../storage/relay.ts';
import { EXWAV_FREQUENCY_FEATURE, type ScanReport } from '../scan/analyze.ts';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { derivedPointerWriter, loadDerivedPointers, type DerivedPointer } from './derived.ts';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { defaultProfilePlan, PASSTHROUGH_RECIPE, type DeliveredFile, type ProfilePlan } from './manifest.ts';
import { crc32Update } from './original-archive.ts';

/**
 * The shortest sound converted to Opus. A stream that fits one Opus packet came back longer than its source in one
 * browser measured (docs/registry-spec.md section 5.3), and a sound this short saves little.
 */
export const WEB_SOUND_MIN_MS = 50;

/** Sounds stored without loss, which the Opus and Vorbis recipes convert; a sound already lossy stays as it is. */
const LOSSLESS_SOUND_EXTENSIONS = new Set(['wav', 'flac']);

/** BMP depths that hold no alpha and that every decoder reads to the same pixels. */
const CONVERTED_BMP_DEPTHS = new Set([1, 4, 8, 24]);

/**
 * The recipes a source file's extension names, before its bytes are read: the browser profile's first (Opus, lossless
 * WebP), then the download profile's (Ogg Vorbis, PNG), which LR2 and beatoraja read too.
 */
function recipesOfExtension(path: string): readonly ConversionRecipe[] {
  const extension = inputExtensionOf(path);
  if (LOSSLESS_SOUND_EXTENSIONS.has(extension)) return [WEB_OPUS_RECIPE, BEMUSE_OGG_RECIPE];
  return extension === 'bmp' ? [WEB_WEBP_RECIPE, WEB_PNG_RECIPE] : [];
}

/**
 * Whether a source file's extension names a web recipe: a profile of converted files then most likely delivers another
 * file in its place.
 */
export const hasWebRecipe = (path: string): boolean => recipesOfExtension(path).length > 0;

/**
 * The recipes that convert a source file (section 5.3): Opus for a WAV or FLAC sound at least `WEB_SOUND_MIN_MS` long
 * and Ogg Vorbis for any WAV or FLAC whose header it reads; lossless WebP and PNG for a BMP without alpha. A file whose
 * header does not say so is left as it is.
 */
export function webRecipesFor(path: string, bytes: Uint8Array): ConversionRecipe[] {
  return recipesOfExtension(path).filter((recipe) => {
    if (recipe === WEB_OPUS_RECIPE) return (soundDurationMs(bytes) ?? 0) >= WEB_SOUND_MIN_MS;
    if (recipe === BEMUSE_OGG_RECIPE) return soundDurationMs(bytes) !== undefined;
    return CONVERTED_BMP_DEPTHS.has(bmpBitsPerPixel(bytes) ?? 0);
  });
}

export type { DerivedPointer, KeptReason } from './derived.ts';

/** The converted files of a draft, by the source's SHA-256. */
export interface WebConversions {
  /** For the browser profile: sounds as Ogg Opus, images as lossless WebP. */
  sounds: Map<string, DeliveredFile>;
  images: Map<string, DeliveredFile>;
  /** For the download profile: sounds as Ogg Vorbis, images as PNG. */
  vorbisSounds: Map<string, DeliveredFile>;
  pngImages: Map<string, DeliveredFile>;
  /** Conversions a recipe's extension names that leave the file as it is. */
  kept: number;
  /** The bytes of the converted sources, once a source, and of what they became. */
  sourceBytes: number;
  convertedBytes: number;
}

/** A source with the recipes to run on it. */
export interface WebConversionItem {
  path: string;
  sha256: string;
  size: number;
  recipes: ConversionRecipe[];
}

/**
 * The sources the web recipes take, by SHA-256, and how many conversions are left out: of a file too large to convert,
 * and, where `keepsFrequency` says a chart plays a sound at an `#EXWAV` frequency, of every sound to Opus. A file two
 * paths share is taken once.
 */
export function planWebConversions(
  files: readonly { path: string; sha256: string; size: number }[],
  assetPaths: readonly string[],
  keepsFrequency: boolean,
): { items: Map<string, WebConversionItem>; kept: number } {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const items = new Map<string, WebConversionItem>();
  const seen = new Set<string>();
  let kept = 0;
  for (const path of assetPaths) {
    const file = byPath.get(path);
    const recipes = recipesOfExtension(path);
    if (file === undefined || recipes.length === 0 || seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    const wanted = recipes.filter(
      (recipe) => file.size <= MAX_CONVERSION_INPUT_BYTES && !(keepsFrequency && recipe === WEB_OPUS_RECIPE),
    );
    kept += recipes.length - wanted.length;
    if (wanted.length > 0) items.set(file.sha256, { path, sha256: file.sha256, size: file.size, recipes: wanted });
  }
  return { items, kept };
}

/** The web conversions of a preparation, which hands them the sources as it reads them. */
export interface WebConversionRun {
  /** How many sources are left to convert. */
  readonly total: number;
  /** Whether the source of this SHA-256 is to be converted: its bytes then go to `convert`. */
  wants(sha256: string): boolean;
  /** Converts a source by each recipe it is left for and stores the results as blobs; returns the results. */
  convert(sha256: string, bytes: Uint8Array): Promise<{ sha256: string; bytes: Uint8Array }[]>;
  /** Records the last pointers and returns the conversions, once every source it wants was converted. */
  finish(): Promise<WebConversions>;
}

/**
 * Starts the web conversions of a draft's assets (docs/registry-spec.md section 5.3), in the Container: lossless
 * sounds to Ogg Opus and BMP images to lossless WebP for the browser profile, and the same sounds to Ogg Vorbis and
 * images to PNG for the download profile. A result is stored as a blob under its own SHA-256 and recorded by recipe
 * and source in `derived_files`, as is a file that stays as it is; the records of every source are read in one query a
 * recipe, so a rerun converts only what is left. A file is kept as it is when its header does not fit the recipe, when
 * FFmpeg cannot read it, or when the result is no smaller. No sound is converted to Opus when a chart plays one at an
 * `#EXWAV` frequency: the player pitches it against the file's sample rate, which Opus does not keep and Vorbis does.
 * Returns undefined when the rights do not allow derivatives or no Container is configured. The caller decides how
 * many conversions run at once (`CONVERSIONS_IN_FLIGHT`); `r2` runs each R2 call.
 */
export async function startWebConversions(
  runner: JobRunner,
  input: {
    report: ScanReport;
    assetPaths: readonly string[];
    rights: Rights;
    blobKey: (sha256: string) => string;
    destination?: (sha256: string, size: number) => string;
    r2: <T>(task: () => Promise<T>) => Promise<T>;
    /** Filled with each result's CRC-32 by its SHA-256 as it is converted, when the compact ZIP is made. */
    crc32s?: Map<string, number>;
    /** The relays of R2 calls, where they are bound: the results are stored and looked for through them. */
    relay?: RelayedStore;
  },
): Promise<WebConversionRun | undefined> {
  const converter = runner.converter;
  if (!input.rights.derivatives || converter === undefined) return undefined;
  const { ARTIFACTS: artifacts, DB } = runner.env;
  if (artifacts === undefined) throw new Error('Storage is not configured.');
  const relay = input.relay;
  const sizeOf = async (key: string) =>
    relay === undefined ? await input.r2(() => blobSize(artifacts, key)) : relay.size(key);
  // Each source with the recipes still to run on it.
  const { items, kept } = planWebConversions(
    input.report.files,
    input.assetPaths,
    input.report.charts.some((chart) => chart.features.includes(EXWAV_FREQUENCY_FEATURE)),
  );
  const result: WebConversions = {
    sounds: new Map(),
    images: new Map(),
    vorbisSounds: new Map(),
    pngImages: new Map(),
    kept,
    sourceBytes: 0,
    convertedBytes: 0,
  };
  const target = new Map<ConversionRecipe, Map<string, DeliveredFile>>([
    [WEB_OPUS_RECIPE, result.sounds],
    [WEB_WEBP_RECIPE, result.images],
    [BEMUSE_OGG_RECIPE, result.vorbisSounds],
    [WEB_PNG_RECIPE, result.pngImages],
  ]);
  const counted = new Set<string>();
  const record = (item: { sha256: string; size: number }, recipe: ConversionRecipe, pointer: DerivedPointer) => {
    if ('kept' in pointer) {
      result.kept += 1;
      return;
    }
    target.get(recipe)!.set(item.sha256, { sha256: pointer.sha256, size: pointer.size, mediaType: recipe.mediaType });
    if (!counted.has(item.sha256)) {
      counted.add(item.sha256);
      result.sourceBytes += item.size;
    }
    result.convertedBytes += pointer.size;
  };
  for (const recipe of target.keys()) {
    const sources = [...items.values()].filter((item) => item.recipes.includes(recipe)).map((item) => item.sha256);
    const known = await loadDerivedPointers(DB, recipe.recipeId, sources);
    await runWithConcurrency(
      [...known],
      relay === undefined ? R2_CONCURRENCY : known.size,
      async ([sha256, pointer]) => {
        // A converted blob no release holds may have been collected since: convert it again.
        if (!('kept' in pointer) && (await sizeOf(input.blobKey(pointer.sha256))) === null) return;
        const item = items.get(sha256)!;
        record(item, recipe, pointer);
        item.recipes = item.recipes.filter((left) => left !== recipe);
        if (item.recipes.length === 0) items.delete(sha256);
      },
    );
  }
  const writer = derivedPointerWriter(DB, runner.now);
  const convertBy = async (
    item: { path: string; sha256: string; size: number },
    recipe: ConversionRecipe,
    bytes: Uint8Array,
    convertible: boolean,
  ): Promise<{ sha256: string; bytes: Uint8Array } | undefined> => {
    let pointer: DerivedPointer;
    let output: Uint8Array | undefined;
    if (!convertible) {
      pointer = { kept: 'not-convertible' };
    } else {
      try {
        output = await converter.convert(recipe.recipeId, inputExtensionOf(item.path), bytes);
      } catch (error) {
        // FFmpeg refusing the file is final; anything else (a Container that did not answer) is tried again.
        if (!isConversionRefusal(error)) throw error;
      }
      if (output === undefined) {
        pointer = { kept: 'conversion-failed' };
      } else if (output.length === 0 || output.length >= bytes.length) {
        pointer = { kept: 'not-smaller' };
        output = undefined;
      } else {
        const converted = output;
        const sha256Out = await sha256HexAsync(converted);
        input.crc32s?.set(sha256Out, crc32Update(0, converted));
        const key = input.destination?.(sha256Out, converted.length) ?? input.blobKey(sha256Out);
        if (relay !== undefined && converted.length <= RELAY_FILE_MAX_BYTES) {
          await relay.put({ key, bytes: converted, sha256: sha256Out, contentType: recipe.mediaType });
        } else {
          await input.r2(() =>
            artifacts.put(key, converted, { sha256: sha256Out, httpMetadata: { contentType: recipe.mediaType } }),
          );
        }
        pointer = { sha256: sha256Out, size: converted.length };
      }
    }
    writer.add(recipe, item.sha256, pointer);
    record(item, recipe, pointer);
    return 'kept' in pointer || output === undefined ? undefined : { sha256: pointer.sha256, bytes: output };
  };
  return {
    total: items.size,
    wants: (sha256) => items.has(sha256),
    async convert(sha256, bytes) {
      const item = items.get(sha256);
      if (item === undefined) throw new Error(`The file ${sha256} is not converted for the web.`);
      const convertible = new Set(webRecipesFor(item.path, bytes));
      const outputs = await Promise.all(
        item.recipes.map((recipe) => convertBy(item, recipe, bytes, convertible.has(recipe))),
      );
      return outputs.filter((output) => output !== undefined);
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
 * - `native-web-opus`, the browser profile, when a file was converted for it: the sounds as Ogg Opus, the images as
 *   lossless WebP, the videos as WebM and the SoundFonts as SFe banks of Ogg Vorbis samples. It needs `audio-opus`
 *   when it holds an Opus sound.
 * - `native-web`, the download profile, when a file was converted for it or when the originals may not be downloaded:
 *   the sounds as Ogg Vorbis and the images as PNG, which LR2, beatoraja and browsers read, and the videos as they
 *   were uploaded, which LR2 and beatoraja play and no browser plays in every format. The SoundFonts stay as they
 *   were uploaded too, as whether KaleidBeat reads an SFe bank is not known. It needs `audio-ogg-vorbis`
 *   when it holds a Vorbis sound. With nothing converted it passes the originals through.
 * - `native-original`, when the originals may be downloaded: every file as it was uploaded.
 *
 * A browser that does not decode Ogg Opus takes the download profile. A converted video needs no capability: a
 * browser that does not play WebM transcodes it as it would the original. Nor does a SoundFont: the synthesizer
 * decodes its Vorbis samples itself.
 */
/** The ID of the browser profile, the one that delivers the converted videos and the compressed SoundFonts. */
export const BROWSER_PROFILE_ID = 'native-web-opus';

export function planWebProfiles(
  rights: Pick<Rights, 'originalDownload'>,
  converted: Partial<Pick<WebConversions, 'sounds' | 'images' | 'vorbisSounds' | 'pngImages'>> | undefined,
  convertedVideos?: ReadonlyMap<string, DeliveredFile>,
  convertedSoundFonts?: ReadonlyMap<string, DeliveredFile>,
): ProfilePlan[] {
  const none = new Map<string, DeliveredFile>();
  const sounds = converted?.sounds ?? none;
  const images = converted?.images ?? none;
  const vorbis = converted?.vorbisSounds ?? none;
  const png = converted?.pngImages ?? none;
  const videos = convertedVideos ?? none;
  const soundFonts = convertedSoundFonts ?? none;
  const browser = new Map([...sounds, ...images, ...videos, ...soundFonts]);
  const download = new Map([...vorbis, ...png]);
  if (browser.size === 0 && download.size === 0) return [defaultProfilePlan(rights)];
  const plans: ProfilePlan[] = [];
  if (browser.size > 0) {
    // The recipe of the files it has most of names the profile's conversion; the others are its parameters.
    const main =
      sounds.size > 0
        ? WEB_OPUS_RECIPE
        : images.size > 0
          ? WEB_WEBP_RECIPE
          : videos.size > 0
            ? WEB_VP9_RECIPE
            : SOUND_FONT_SFE_RECIPE;
    plans.push({
      id: BROWSER_PROFILE_ID,
      kind: 'optimized',
      ...(sounds.size > 0 ? { capabilities: ['audio-opus'] } : {}),
      conversion: {
        recipeId: main.recipeId,
        toolchain: main.toolchain,
        parameters: {
          ...main.parameters,
          ...(images.size === 0 || main === WEB_WEBP_RECIPE ? {} : { imageRecipe: WEB_WEBP_RECIPE.recipeId }),
          ...(videos.size === 0 || main === WEB_VP9_RECIPE ? {} : { videoRecipe: WEB_VP9_RECIPE.recipeId }),
          ...(soundFonts.size === 0 || main === SOUND_FONT_SFE_RECIPE
            ? {}
            : { soundFontRecipe: SOUND_FONT_SFE_RECIPE.recipeId }),
        },
      },
      converted: browser,
    });
  }
  if (download.size > 0 || !rights.originalDownload) {
    const main = vorbis.size > 0 ? BEMUSE_OGG_RECIPE : png.size > 0 ? WEB_PNG_RECIPE : undefined;
    plans.push({
      id: 'native-web',
      kind: 'optimized',
      ...(vorbis.size > 0 ? { capabilities: ['audio-ogg-vorbis'] } : {}),
      conversion:
        main === undefined
          ? { ...PASSTHROUGH_RECIPE, parameters: {} }
          : {
              recipeId: main.recipeId,
              toolchain: main.toolchain,
              parameters: {
                ...main.parameters,
                ...(png.size === 0 || main === WEB_PNG_RECIPE ? {} : { imageRecipe: WEB_PNG_RECIPE.recipeId }),
              },
            },
      converted: download,
    });
  }
  if (rights.originalDownload) plans.push({ id: 'native-original', kind: 'original' });
  return plans;
}
