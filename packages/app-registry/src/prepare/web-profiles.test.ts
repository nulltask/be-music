import { describe, expect, test } from 'vite-plus/test';
import {
  BEMUSE_OGG_RECIPE,
  SOUND_FONT_SFE_RECIPE,
  WEB_OPUS_RECIPE,
  WEB_PNG_RECIPE,
  WEB_VP9_RECIPE,
  WEB_WEBP_RECIPE,
} from '../convert/recipes.ts';
import { bmpText, wavText } from '../test-support/support.ts';
import { PASSTHROUGH_RECIPE } from './manifest.ts';
import { hasWebRecipe, planWebConversions, planWebProfiles, webRecipesFor, WEB_SOUND_MIN_MS } from './web-profiles.ts';

const bytesOf = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));
const sha = (n: number) => n.toString(16).padStart(64, '0');
const file = (n: number, mediaType: string) => ({ sha256: sha(n), size: n, mediaType });

describe('hasWebRecipe', () => {
  test('names the lossless sounds and BMP images, whatever the case of the extension', () => {
    expect(['song/kick.wav', 'song/Kick.WAV', 'a.flac', 'bg.BMP'].map(hasWebRecipe)).toEqual([true, true, true, true]);
    expect(['a.ogg', 'a.mp3', 'bg.png', 'movie.mpg', 'a.bms', 'wav'].map(hasWebRecipe)).toEqual(
      Array.from({ length: 6 }, () => false),
    );
  });
});

describe('webRecipesFor', () => {
  test('converts a lossless sound to Vorbis, and to Opus when it is long enough', () => {
    expect(webRecipesFor('song/Kick.WAV', bytesOf(wavText(WEB_SOUND_MIN_MS)))).toEqual([
      WEB_OPUS_RECIPE,
      BEMUSE_OGG_RECIPE,
    ]);
    expect(webRecipesFor('song/kick.wav', bytesOf(wavText(WEB_SOUND_MIN_MS - 1)))).toEqual([BEMUSE_OGG_RECIPE]);
  });

  test('leaves a sound that is already lossy, or whose header it cannot read', () => {
    expect(webRecipesFor('song/kick.ogg', bytesOf(wavText(200)))).toEqual([]);
    expect(webRecipesFor('song/kick.mp3', bytesOf(wavText(200)))).toEqual([]);
    expect(webRecipesFor('song/kick.wav', bytesOf('RIFFkick'))).toEqual([]);
  });

  test('converts a BMP without alpha to WebP and to PNG, and leaves the other images', () => {
    expect(webRecipesFor('song/bg.bmp', bytesOf(bmpText(24)))).toEqual([WEB_WEBP_RECIPE, WEB_PNG_RECIPE]);
    expect(webRecipesFor('song/bg.bmp', bytesOf(bmpText(8)))).toEqual([WEB_WEBP_RECIPE, WEB_PNG_RECIPE]);
    expect(webRecipesFor('song/bg.bmp', bytesOf(bmpText(32)))).toEqual([]);
    expect(webRecipesFor('song/bg.bmp', bytesOf(bmpText(16)))).toEqual([]);
    expect(webRecipesFor('song/bg.png', bytesOf(bmpText(24)))).toEqual([]);
    expect(webRecipesFor('song/bg.jpg', bytesOf(bmpText(24)))).toEqual([]);
  });
});

describe('planWebProfiles', () => {
  const sounds = new Map([[sha(1), file(11, 'audio/ogg')]]);
  const images = new Map([[sha(2), file(12, 'image/webp')]]);
  const vorbisSounds = new Map([[sha(1), file(21, 'audio/ogg')]]);
  const pngImages = new Map([[sha(2), file(22, 'image/png')]]);
  const videos = new Map([[sha(3), file(13, 'video/webm')]]);
  const none = new Map<string, never>();
  const all = { sounds, images, vorbisSounds, pngImages };

  test('keeps the one profile of a draft nothing was converted for', () => {
    expect(planWebProfiles({ originalDownload: false }, undefined)).toMatchObject([
      { id: 'native-web', kind: 'optimized', conversion: PASSTHROUGH_RECIPE },
    ]);
    expect(planWebProfiles({ originalDownload: true }, { sounds: none, images: none })).toEqual([
      { id: 'native-original', kind: 'original' },
    ]);
  });

  test('puts the browser profile first, then the download profile, then the originals', () => {
    const plans = planWebProfiles({ originalDownload: true }, all, videos);
    expect(plans.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web', 'native-original']);
    expect(plans[0]).toMatchObject({
      kind: 'optimized',
      capabilities: ['audio-opus'],
      conversion: {
        recipeId: 'web-opus-0',
        toolchain: WEB_OPUS_RECIPE.toolchain,
        parameters: {
          codec: 'libopus',
          bitrate: 96000,
          monoBitrate: 48000,
          imageRecipe: 'web-webp-0',
          videoRecipe: 'web-vp9-0',
        },
      },
    });
    expect(plans[0]!.converted).toEqual(new Map([...sounds, ...images, ...videos]));
    // The download profile reads in LR2 and beatoraja: Vorbis, PNG, and the videos as they were uploaded.
    expect(plans[1]).toMatchObject({
      kind: 'optimized',
      capabilities: ['audio-ogg-vorbis'],
      conversion: {
        recipeId: 'bemuse-ogg-0',
        toolchain: BEMUSE_OGG_RECIPE.toolchain,
        parameters: { codec: 'libvorbis', quality: 3, imageRecipe: 'web-png-0' },
      },
    });
    expect(plans[1]!.converted).toEqual(new Map([...vorbisSounds, ...pngImages]));
  });

  test('names the recipe of what was converted, with no capability where no sound was', () => {
    const plans = planWebProfiles({ originalDownload: true }, { images, pngImages });
    expect(plans.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web', 'native-original']);
    expect(plans[0]!.capabilities).toBeUndefined();
    expect(plans[0]!.conversion).toEqual({
      recipeId: 'web-webp-0',
      toolchain: WEB_WEBP_RECIPE.toolchain,
      parameters: { codec: 'libwebp', lossless: true, compressionLevel: 4, quality: 75 },
    });
    expect(plans[1]!.capabilities).toBeUndefined();
    expect(plans[1]!.conversion).toEqual({
      recipeId: 'web-png-0',
      toolchain: WEB_PNG_RECIPE.toolchain,
      parameters: { codec: 'png', prediction: 'mixed' },
    });
  });

  test('passes the originals through in the download profile when only videos were converted', () => {
    const shared = planWebProfiles({ originalDownload: false }, undefined, videos);
    expect(shared.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web']);
    expect(shared[0]!.conversion).toEqual({
      recipeId: 'web-vp9-0',
      toolchain: WEB_VP9_RECIPE.toolchain,
      parameters: { codec: 'libvpx-vp9', crf: 32, speed: 5 },
    });
    expect(shared[1]).toMatchObject({ conversion: PASSTHROUGH_RECIPE, converted: new Map() });
    // Where the originals may be downloaded, they are what a download of the uploaded files is.
    const downloadable = planWebProfiles({ originalDownload: true }, undefined, videos);
    expect(downloadable.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-original']);
  });

  test('delivers the compressed SoundFonts in the browser profile only', () => {
    const soundFonts = new Map([[sha(4), file(14, 'application/octet-stream')]]);
    const alone = planWebProfiles({ originalDownload: false }, undefined, undefined, soundFonts);
    expect(alone.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web']);
    expect(alone[0]).toMatchObject({
      conversion: { recipeId: 'soundfont-sfe-vorbis-0', toolchain: SOUND_FONT_SFE_RECIPE.toolchain },
      converted: soundFonts,
    });
    expect(alone[0]!.capabilities).toBeUndefined();
    expect(alone[1]).toMatchObject({ conversion: PASSTHROUGH_RECIPE, converted: new Map() });
    const mixed = planWebProfiles({ originalDownload: true }, all, videos, soundFonts);
    expect(mixed[0]!.conversion?.parameters).toMatchObject({
      videoRecipe: 'web-vp9-0',
      soundFontRecipe: 'soundfont-sfe-vorbis-0',
    });
    expect(mixed[0]!.converted?.get(sha(4))).toEqual(file(14, 'application/octet-stream'));
    expect(mixed[1]!.converted?.has(sha(4))).toBe(false);
  });
});

describe('planWebConversions', () => {
  const file = (path: string, sha256 = path, size = 1) => ({ path, sha256, size });
  const recipesOf = (plan: ReturnType<typeof planWebConversions>) =>
    [...plan.items].map(([sha256, item]) => [sha256, item.path, item.recipes]);

  test('lists each source once with the recipes its extension names', () => {
    const files = [file('a.wav', 'a'), file('copy.wav', 'a'), file('b.bmp'), file('c.ogg'), file('unused.wav')];
    const plan = planWebConversions(files, ['a.wav', 'copy.wav', 'b.bmp', 'c.ogg', 'missing.wav'], false);
    expect(recipesOf(plan)).toEqual([
      ['a', 'a.wav', [WEB_OPUS_RECIPE, BEMUSE_OGG_RECIPE]],
      ['b.bmp', 'b.bmp', [WEB_WEBP_RECIPE, WEB_PNG_RECIPE]],
    ]);
    expect(plan.kept).toBe(0);
  });

  test('counts what it leaves out: files too large, and Opus where a chart sets a frequency', () => {
    const files = [file('a.wav'), file('b.bmp', 'b', Number.MAX_SAFE_INTEGER)];
    const plan = planWebConversions(files, ['a.wav', 'b.bmp'], true);
    expect(recipesOf(plan)).toEqual([['a.wav', 'a.wav', [BEMUSE_OGG_RECIPE]]]);
    expect(plan.kept).toBe(3);
  });
});
