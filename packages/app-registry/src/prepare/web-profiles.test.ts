import { describe, expect, test } from 'vite-plus/test';
import { WEB_OPUS_RECIPE, WEB_PNG_RECIPE, WEB_VP9_RECIPE } from '../convert/recipes.ts';
import { bmpText, wavText } from '../test-support/support.ts';
import { PASSTHROUGH_RECIPE } from './manifest.ts';
import { planWebProfiles, webRecipeFor, WEB_SOUND_MIN_MS } from './web-profiles.ts';

const bytesOf = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));
const sha = (n: number) => n.toString(16).padStart(64, '0');
const file = (n: number, mediaType: string) => ({ sha256: sha(n), size: n, mediaType });

describe('webRecipeFor', () => {
  test('converts a lossless sound that is long enough to Opus', () => {
    expect(webRecipeFor('song/Kick.WAV', bytesOf(wavText(WEB_SOUND_MIN_MS)))).toBe(WEB_OPUS_RECIPE);
    expect(webRecipeFor('song/kick.wav', bytesOf(wavText(WEB_SOUND_MIN_MS - 1)))).toBeUndefined();
  });

  test('leaves a sound that is already lossy, or whose header it cannot read', () => {
    expect(webRecipeFor('song/kick.ogg', bytesOf(wavText(200)))).toBeUndefined();
    expect(webRecipeFor('song/kick.mp3', bytesOf(wavText(200)))).toBeUndefined();
    expect(webRecipeFor('song/kick.wav', bytesOf('RIFFkick'))).toBeUndefined();
  });

  test('converts a BMP without alpha to PNG, and leaves the other images', () => {
    expect(webRecipeFor('song/bg.bmp', bytesOf(bmpText(24)))).toBe(WEB_PNG_RECIPE);
    expect(webRecipeFor('song/bg.bmp', bytesOf(bmpText(8)))).toBe(WEB_PNG_RECIPE);
    expect(webRecipeFor('song/bg.bmp', bytesOf(bmpText(32)))).toBeUndefined();
    expect(webRecipeFor('song/bg.bmp', bytesOf(bmpText(16)))).toBeUndefined();
    expect(webRecipeFor('song/bg.png', bytesOf(bmpText(24)))).toBeUndefined();
    expect(webRecipeFor('song/bg.jpg', bytesOf(bmpText(24)))).toBeUndefined();
  });
});

describe('planWebProfiles', () => {
  const sounds = new Map([[sha(1), file(11, 'audio/ogg')]]);
  const images = new Map([[sha(2), file(12, 'image/png')]]);
  const none = new Map<string, never>();

  test('keeps the one profile of a draft nothing was converted for', () => {
    expect(planWebProfiles({ originalDownload: false }, undefined)).toMatchObject([
      { id: 'native-web', kind: 'optimized', conversion: PASSTHROUGH_RECIPE },
    ]);
    expect(planWebProfiles({ originalDownload: true }, { sounds: none, images: none })).toEqual([
      { id: 'native-original', kind: 'original' },
    ]);
  });

  test('puts the Opus profile first and a profile without loss after it', () => {
    const plans = planWebProfiles({ originalDownload: false }, { sounds, images });
    expect(plans.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web']);
    expect(plans[0]).toMatchObject({
      kind: 'optimized',
      capabilities: ['audio-opus'],
      conversion: {
        recipeId: 'web-opus-1',
        toolchain: WEB_OPUS_RECIPE.toolchain,
        parameters: { codec: 'libopus', bitrate: 128000, imageRecipe: 'web-png-1' },
      },
    });
    expect([...plans[0]!.converted!.keys()]).toEqual([sha(1), sha(2)]);
    // The fallback keeps the original sounds, and the PNG images, which lose nothing.
    expect(plans[1]).toMatchObject({ kind: 'optimized', conversion: { recipeId: 'web-png-1' } });
    expect(plans[1]!.capabilities).toBeUndefined();
    expect([...plans[1]!.converted!.keys()]).toEqual([sha(2)]);
  });

  test('falls back to the originals when they may be downloaded', () => {
    const plans = planWebProfiles({ originalDownload: true }, { sounds, images: none });
    expect(plans.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-original']);
    expect(plans[0]!.conversion!.parameters).toEqual({ codec: 'libopus', bitrate: 128000 });
  });

  test('offers the PNG images beside the originals when no sound was converted', () => {
    const plans = planWebProfiles({ originalDownload: true }, { sounds: none, images });
    expect(plans.map((plan) => plan.id)).toEqual(['native-web', 'native-original']);
    expect(plans[0]!.conversion).toEqual({
      recipeId: 'web-png-1',
      toolchain: WEB_PNG_RECIPE.toolchain,
      parameters: { codec: 'png', prediction: 'mixed' },
    });
    const passthrough = planWebProfiles({ originalDownload: false }, { sounds, images: none });
    expect(passthrough[1]).toMatchObject({ id: 'native-web', conversion: PASSTHROUGH_RECIPE });
  });

  test('delivers the converted videos wherever a converted file is, with no capability of their own', () => {
    const videos = new Map([[sha(3), file(13, 'video/webm')]]);
    const all = planWebProfiles({ originalDownload: false }, { sounds, images }, videos);
    expect(all.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-web']);
    expect(all[0]!.capabilities).toEqual(['audio-opus']);
    expect(all[0]!.conversion!.parameters).toMatchObject({ imageRecipe: 'web-png-1', videoRecipe: 'web-vp9-1' });
    expect([...all[0]!.converted!.keys()]).toEqual([sha(1), sha(2), sha(3)]);
    expect(all[1]!.conversion).toMatchObject({ recipeId: 'web-png-1', parameters: { videoRecipe: 'web-vp9-1' } });
    expect([...all[1]!.converted!.keys()]).toEqual([sha(2), sha(3)]);

    // Only videos converted: one profile names the video recipe, and the originals follow where they may be downloaded.
    const only = planWebProfiles({ originalDownload: true }, undefined, videos);
    expect(only.map((plan) => plan.id)).toEqual(['native-web', 'native-original']);
    expect(only[0]!.conversion).toEqual({
      recipeId: 'web-vp9-1',
      toolchain: WEB_VP9_RECIPE.toolchain,
      parameters: { codec: 'libvpx-vp9', crf: 32, speed: 5 },
    });
    expect(only[0]!.capabilities).toBeUndefined();
    const withSounds = planWebProfiles({ originalDownload: true }, { sounds, images: none }, videos);
    expect(withSounds.map((plan) => plan.id)).toEqual(['native-web-opus', 'native-original']);
    expect(withSounds[0]!.conversion!.parameters).toEqual({
      codec: 'libopus',
      bitrate: 128000,
      videoRecipe: 'web-vp9-1',
    });
  });
});
