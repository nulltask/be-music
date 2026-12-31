/**
 * The conversions the Registry runs in its Containers (docs/registry-spec.md sections 5.3 and 5.4). A recipe is a pure
 * FFmpeg argument array over two local paths: no shell, no network protocol, one audio, image or video stream in and
 * one out.
 * A stored result is reused for the same recipe ID and source, whatever made it, so a recipe takes a new ID whenever its
 * output would change, also before its first stable version (docs/versioning.md section 6). `recipes.test.ts` notices a
 * change that keeps the ID.
 */

import { PREVIEW_SECONDS } from './preview-section.ts';
import { unknownRecipe } from './failures.ts';

/**
 * The toolchain every recipe runs on: the prebuilt FFmpeg the Container image pins (`container/Dockerfile`), the LGPL
 * build of BtbN/FFmpeg-Builds, which has no GPL or nonfree components.
 */
export const FFMPEG_TOOLCHAIN = 'ffmpeg n8.1.3-1018-g945159fc5b lgpl (BtbN autobuild-2026-11-30-12-45)';

export interface ConversionRecipe {
  recipeId: string;
  toolchain: string;
  /** The extension of what the recipe writes. */
  outputExtension: string;
  mediaType: string;
  /** What the manifest records of it (`Profile.conversion.parameters`). */
  parameters: Record<string, string | number | boolean>;
}

/**
 * Keysounds as Ogg Vorbis (section 5.3), for Bemuse and for the download profile, which LR2 and beatoraja play; one
 * conversion serves both. The sample rate, channels and length stay as they are, and nothing is
 * normalized, so the keysounds keep their balance and timing. Quality 3 follows bemuse-tools' default (inferred from
 * its packer; not measured against it).
 */
export const BEMUSE_OGG_RECIPE: ConversionRecipe = {
  recipeId: 'bemuse-ogg-0',
  toolchain: FFMPEG_TOOLCHAIN,
  outputExtension: 'ogg',
  mediaType: 'audio/ogg',
  parameters: { codec: 'libvorbis', quality: 3 },
};

/**
 * Web keysounds as Ogg Opus (section 5.3). Opus is the lossy codec whose decoded length and sample positions matched
 * the source in every browser measured; Ogg Vorbis lost samples in two of three, so the web profile has no Vorbis
 * variant. FFmpeg resamples to the Opus rate nearest the source (48 kHz for 44.1 kHz) and writes the pre-skip and the
 * final granule position, from which a decoder restores the source's length. Nothing is normalized or trimmed.
 *
 * A stereo sound takes 96 kbit/s, the lower end of what Xiph recommends for stored music ("96 - 128" kbit/s,
 * wiki.xiph.org/Opus_Recommended_Settings), where Opus 1.1 scored 4.65 of 5 in the public multiformat listening
 * test of July 2014 (listening-test.coresv.net), ahead of AAC, Vorbis and MP3. A mono sound takes half, as its one
 * channel carries half of what two do (`monoBitrate`). An earlier recipe gave every sound
 * 128 kbit/s.
 */
export const WEB_OPUS_RECIPE: ConversionRecipe = {
  recipeId: 'web-opus-0',
  toolchain: FFMPEG_TOOLCHAIN,
  outputExtension: 'opus',
  mediaType: 'audio/ogg',
  parameters: { codec: 'libopus', bitrate: 96000, monoBitrate: 48000 },
};

/**
 * Images as PNG for the download profile (section 5.3): a BMP's pixels unchanged, so the colour a BGA keys out stays
 * that colour, in a lossless format LR2, beatoraja and every browser read.
 */
export const WEB_PNG_RECIPE: ConversionRecipe = {
  recipeId: 'web-png-0',
  toolchain: FFMPEG_TOOLCHAIN,
  outputExtension: 'png',
  mediaType: 'image/png',
  parameters: { codec: 'png', prediction: 'mixed' },
};

/**
 * Images as lossless WebP for the browser profile (section 5.3): a BMP's pixels unchanged, so the colour a BGA keys
 * out stays that colour, in about 70% of the bytes PNG takes. LR2 and beatoraja do not read WebP, so the download
 * profile takes PNG. Only BMPs without alpha are converted: libwebp may change the colour under a
 * transparent pixel, and an opaque image is written without alpha, as its BMP had none. `quality` is the effort of
 * the lossless encoder, not a loss: at 100 it tries every way to encode and takes 6 to 18 times as long as at 90,
 * for files at most 1.5% smaller (an earlier recipe did so, and a draft of 192 BMPs took minutes on quarter-vCPU instances).
 * `compressionLevel` is libwebp's method: at 4 with `quality` 75 it takes about two thirds of the time it takes at 6
 * with 90, for files 1% to 2% larger.
 */
export const WEB_WEBP_RECIPE: ConversionRecipe = {
  recipeId: 'web-webp-0',
  toolchain: FFMPEG_TOOLCHAIN,
  outputExtension: 'webp',
  mediaType: 'image/webp',
  parameters: { codec: 'libwebp', lossless: true, compressionLevel: 4, quality: 75 },
};

/**
 * Web BGA video as VP9 in WebM (section 5.3), for the videos no browser plays as they are (MPEG-1/2, WMV, AVI): a
 * browser that plays WebM shows it without the player's own transcode. Constant quality, every frame on its own
 * timestamp (`-fps_mode passthrough`, so a variable frame rate stays one), the frame size unchanged, no audio. H.264
 * would play in more browsers, but the pinned LGPL build has no encoder for it but libopenh264.
 */
export const WEB_VP9_RECIPE: ConversionRecipe = {
  recipeId: 'web-vp9-0',
  toolchain: FFMPEG_TOOLCHAIN,
  outputExtension: 'webm',
  mediaType: 'video/webm',
  parameters: { codec: 'libvpx-vp9', crf: 32, speed: 5 },
};

/**
 * What the SoundFont recipe runs on: the image's FFmpeg, and Node running the bundle of `container/compress-soundfont.ts`
 * with spessasynth_core (`container/Dockerfile`).
 */
export const SOUND_FONT_TOOLCHAIN = `${FFMPEG_TOOLCHAIN}; node v26.13.1; spessasynth_core 4.4.16`;

/**
 * A SoundFont a `.bmd` chart names, for the browser profile (section 5.3): rewritten as an SFe bank whose samples are
 * Ogg Vorbis at quality 5, the way Be-Music's default font is built (`@be-music/audio-synth/ffmpeg`,
 * docs/adr/0057-bmd-synthesis.md). A sample already compressed is not encoded again, and the bank's INFO chunk stays.
 * When the scan listed what the charts play on the font (`ScanChart.soundFontNotes`), the presets, zones and samples
 * none of them plays are removed first (`keep: 'chart-notes'`), and the conversion is recorded under the font and those
 * notes (`soundFontConversionKey`). The download profile keeps the font as it was uploaded: whether KaleidBeat reads
 * an SFe bank is not known. It runs in the video Container, as a font may be far larger than a keysound and holds the
 * Container for minutes. An earlier recipe kept every font whole.
 */
export const SOUND_FONT_SFE_RECIPE: ConversionRecipe = {
  recipeId: 'soundfont-sfe-vorbis-0',
  toolchain: SOUND_FONT_TOOLCHAIN,
  outputExtension: 'sfe',
  mediaType: 'application/octet-stream',
  parameters: { container: 'sfe', codec: 'libvorbis', quality: 5, keep: 'chart-notes' },
};

/** What the preview recipe runs on: the image's FFmpeg, and Node running the bundle of `container/render-preview.ts`. */
export const PREVIEW_TOOLCHAIN = `${FFMPEG_TOOLCHAIN}; node v26.13.1; @be-music/chart-audio-renderer`;

/**
 * The preview of a release whose charts name none (section 5.3.4): one chart rendered with its sounds, every note hit,
 * and cut to its loudest 30 seconds from a measure line (`preview-section.ts`), or the whole of a shorter song. It is
 * Ogg Vorbis, the format charts ship their own previews in, at the quality whose nominal rate is 128 kbit/s. Unlike the
 * other recipes it reads a chart and all of its sounds (`preview-input.ts`), so it is recorded under all of them
 * (`previewConversionKey`). It runs in the video Container, which holds a whole song in memory.
 */
export const PREVIEW_OGG_RECIPE: ConversionRecipe = {
  recipeId: 'preview-ogg-0',
  toolchain: PREVIEW_TOOLCHAIN,
  outputExtension: 'ogg',
  mediaType: 'audio/ogg',
  parameters: { codec: 'libvorbis', quality: 4, seconds: PREVIEW_SECONDS, section: 'loudest-from-measure' },
};

/** Recipes the video Container runs detached (`video-commands.ts`) and the keysound Container refuses. */
export const DETACHED_RECIPE_IDS: ReadonlySet<string> = new Set([
  WEB_VP9_RECIPE.recipeId,
  SOUND_FONT_SFE_RECIPE.recipeId,
  PREVIEW_OGG_RECIPE.recipeId,
]);

export const CONVERSION_RECIPES: Readonly<Record<string, ConversionRecipe>> = {
  [BEMUSE_OGG_RECIPE.recipeId]: BEMUSE_OGG_RECIPE,
  [WEB_OPUS_RECIPE.recipeId]: WEB_OPUS_RECIPE,
  [WEB_PNG_RECIPE.recipeId]: WEB_PNG_RECIPE,
  [WEB_WEBP_RECIPE.recipeId]: WEB_WEBP_RECIPE,
  [WEB_VP9_RECIPE.recipeId]: WEB_VP9_RECIPE,
  [SOUND_FONT_SFE_RECIPE.recipeId]: SOUND_FONT_SFE_RECIPE,
  [PREVIEW_OGG_RECIPE.recipeId]: PREVIEW_OGG_RECIPE,
};

/** The largest input the Container converts in one call: keysounds and images, whose bytes travel over RPC. */
export const MAX_CONVERSION_INPUT_BYTES = 32 * 1024 * 1024;

/**
 * The largest SoundFont converted. The Container holds the font, its decoded samples and the bank it writes in memory
 * (6 GiB on the video instance); a larger font is delivered as it is.
 */
export const MAX_SOUND_FONT_INPUT_BYTES = 512 * 1024 * 1024;

/** The largest chart and sounds, together, a preview is rendered from: they stream into the video Container. */
export const MAX_PREVIEW_INPUT_BYTES = 512 * 1024 * 1024;

/** The largest video converted. It streams from storage into the video Container, whose disk holds it and its result. */
export const MAX_VIDEO_INPUT_BYTES = 1024 * 1024 * 1024;

const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

/** The extension of a source path, lower-cased, as the Container names its input file; `bin` when it has none. */
export function inputExtensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const extension = dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
  return SAFE_EXTENSION.test(extension) ? extension : 'bin';
}

/** One source of an FFmpeg run: the file it reads, and the file each recipe writes of it. */
export interface ConversionJob {
  input: string;
  /** The input's channels as its header gives them, which sets the bitrate of a recipe that has one per layout. */
  channels?: number | undefined;
  outputs: readonly { recipe: ConversionRecipe; output: string }[];
}

/**
 * The FFmpeg arguments of `recipe` reading `input` and writing `output`. Only local files may be opened
 * (`-protocol_whitelist file`), metadata and every stream but the first audio one (the first image or video one for
 * an image or video recipe) are dropped, and one thread keeps a small instance responsive.
 */
export function conversionArgs(recipe: ConversionRecipe, input: string, output: string, channels?: number): string[] {
  return conversionBatchArgs([{ input, channels, outputs: [{ recipe, output }] }]);
}

/**
 * The FFmpeg arguments of one run over several sources, each written by its recipes: every input and then every
 * output, which names its input by its index. One process then decodes a source once for all of its recipes and
 * starts once for all the sources, and starting is most of what a keysound costs. An output has the arguments it has
 * in a run of its own.
 */
export function conversionBatchArgs(jobs: readonly ConversionJob[]): string[] {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error'];
  for (const job of jobs) args.push('-protocol_whitelist', 'file', '-threads', '1', '-i', job.input);
  for (const [index, job] of jobs.entries()) {
    for (const { recipe, output } of job.outputs) args.push(...outputArgs(recipe, index, job.channels), output);
  }
  return args;
}

/** What `recipe` makes of the input at `index`, up to the path it writes. */
function outputArgs(recipe: ConversionRecipe, index: number, channels: number | undefined): string[] {
  const audio = `${index}:a:0`;
  const video = `${index}:v:0`;
  switch (recipe.recipeId) {
    case BEMUSE_OGG_RECIPE.recipeId:
      return [
        '-map',
        audio,
        '-map_metadata',
        '-1',
        '-c:a',
        'libvorbis',
        '-q:a',
        String(recipe.parameters['quality']),
        '-f',
        'ogg',
        '-y',
      ];
    case WEB_OPUS_RECIPE.recipeId:
      return [
        '-map',
        audio,
        '-map_metadata',
        '-1',
        '-c:a',
        'libopus',
        '-b:a',
        String(recipe.parameters[channels === 1 ? 'monoBitrate' : 'bitrate']),
        '-f',
        'ogg',
        '-y',
      ];
    case WEB_PNG_RECIPE.recipeId:
      return [
        '-map',
        video,
        '-map_metadata',
        '-1',
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-pred',
        String(recipe.parameters['prediction']),
        '-f',
        'image2',
        '-update',
        '1',
        '-y',
      ];
    case WEB_WEBP_RECIPE.recipeId:
      return [
        '-map',
        video,
        '-map_metadata',
        '-1',
        '-frames:v',
        '1',
        '-c:v',
        'libwebp',
        '-lossless',
        '1',
        '-compression_level',
        String(recipe.parameters['compressionLevel']),
        '-quality',
        String(recipe.parameters['quality']),
        '-f',
        'webp',
        '-y',
      ];
    case WEB_VP9_RECIPE.recipeId:
      return [
        '-map',
        video,
        '-an',
        '-sn',
        '-dn',
        '-map_metadata',
        '-1',
        '-c:v',
        'libvpx-vp9',
        '-crf',
        String(recipe.parameters['crf']),
        // Constant quality: no bitrate target.
        '-b:v',
        '0',
        '-deadline',
        'good',
        '-cpu-used',
        String(recipe.parameters['speed']),
        '-row-mt',
        '0',
        '-pix_fmt',
        'yuv420p',
        '-fps_mode',
        'passthrough',
        '-f',
        'webm',
        '-y',
      ];
    default:
      throw unknownRecipe(recipe.recipeId);
  }
}
