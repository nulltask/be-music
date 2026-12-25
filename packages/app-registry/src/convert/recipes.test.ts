import { DEFAULT_SOUND_FONT } from '@be-music/audio-synth';
import { describe, expect, test } from 'vite-plus/test';
import {
  BEMUSE_OGG_RECIPE,
  DETACHED_RECIPE_IDS,
  PREVIEW_OGG_RECIPE,
  SOUND_FONT_SFE_RECIPE,
  conversionArgs,
  conversionBatchArgs,
  CONVERSION_RECIPES,
  inputExtensionOf,
  WEB_OPUS_RECIPE,
  WEB_PNG_RECIPE,
  WEB_WEBP_RECIPE,
  WEB_VP9_RECIPE,
} from './recipes.ts';

describe('conversionArgs for a video', () => {
  test('converts the first video stream to VP9 in WebM at constant quality, frame for frame', () => {
    const args = conversionArgs(WEB_VP9_RECIPE, '/tmp/a/in.mpg', '/tmp/a/out.webm');
    expect(args.slice(0, 8)).toEqual(conversionArgs(BEMUSE_OGG_RECIPE, 'a', 'b').slice(0, 8));
    expect(args.slice(8)).toEqual([
      '-i',
      '/tmp/a/in.mpg',
      '-map',
      '0:v:0',
      '-an',
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-c:v',
      'libvpx-vp9',
      '-crf',
      '32',
      '-b:v',
      '0',
      '-deadline',
      'good',
      '-cpu-used',
      '5',
      '-row-mt',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-fps_mode',
      'passthrough',
      '-f',
      'webm',
      '-y',
      '/tmp/a/out.webm',
    ]);
    // No filter scales the frame or changes its rate.
    expect(args.some((arg) => /^-(vf|r|s|filter.*)$/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-vp9-1']).toBe(WEB_VP9_RECIPE);
  });
});

describe('conversionArgs', () => {
  test('converts the first audio stream of a local file to Ogg Vorbis, and nothing else', () => {
    const args = conversionArgs(BEMUSE_OGG_RECIPE, '/tmp/a/in.wav', '/tmp/a/out.ogg');
    expect(args).toEqual([
      '-hide_banner',
      '-nostdin',
      '-loglevel',
      'error',
      '-protocol_whitelist',
      'file',
      '-threads',
      '1',
      '-i',
      '/tmp/a/in.wav',
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-c:a',
      'libvorbis',
      '-q:a',
      '3',
      '-f',
      'ogg',
      '-y',
      '/tmp/a/out.ogg',
    ]);
    // No filter touches the samples: no resampling, no gain, no trimming.
    expect(args.some((arg) => /^-(af|ar|ac|filter)/.test(arg))).toBe(false);
  });

  test('converts a web keysound to Ogg Opus at the recipe bitrate, with no filter of its own', () => {
    const args = conversionArgs(WEB_OPUS_RECIPE, '/tmp/a/in.wav', '/tmp/a/out.opus');
    expect(args.slice(8)).toEqual([
      '-i',
      '/tmp/a/in.wav',
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-c:a',
      'libopus',
      '-b:a',
      '96000',
      '-f',
      'ogg',
      '-y',
      '/tmp/a/out.opus',
    ]);
    expect(args.slice(0, 8)).toEqual(conversionArgs(BEMUSE_OGG_RECIPE, 'a', 'b').slice(0, 8));
    expect(args.some((arg) => /^-(af|ar|ac|filter)/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-opus-2']).toBe(WEB_OPUS_RECIPE);
    expect(WEB_OPUS_RECIPE).toMatchObject({ outputExtension: 'opus', mediaType: 'audio/ogg' });
  });

  test('gives a mono keysound half the bitrate of a stereo one, and an unknown layout the stereo one', () => {
    const bitrateOf = (channels?: number) => {
      const args = conversionArgs(WEB_OPUS_RECIPE, 'in.wav', 'out.opus', channels);
      return args[args.indexOf('-b:a') + 1];
    };
    expect(bitrateOf(1)).toBe('48000');
    expect(bitrateOf(2)).toBe('96000');
    expect(bitrateOf(6)).toBe('96000');
    expect(bitrateOf()).toBe('96000');
    // A recipe without a bitrate is the same whatever the layout.
    expect(conversionArgs(BEMUSE_OGG_RECIPE, 'a', 'b', 1)).toEqual(conversionArgs(BEMUSE_OGG_RECIPE, 'a', 'b', 2));
  });

  test('converts the first image of a web image to one lossless WebP, without scaling it', () => {
    const args = conversionArgs(WEB_WEBP_RECIPE, '/tmp/a/in.bmp', '/tmp/a/out.webp');
    expect(args.slice(8)).toEqual([
      '-i',
      '/tmp/a/in.bmp',
      '-map',
      '0:v:0',
      '-map_metadata',
      '-1',
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-lossless',
      '1',
      '-compression_level',
      '4',
      '-quality',
      '75',
      '-f',
      'webp',
      '-y',
      '/tmp/a/out.webp',
    ]);
    expect(args.some((arg) => /^-(vf|s|pix_fmt|filter)/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-webp-3']).toBe(WEB_WEBP_RECIPE);
    expect(WEB_WEBP_RECIPE).toMatchObject({ outputExtension: 'webp', mediaType: 'image/webp' });
  });

  test('converts the first image of a download image to one PNG, without scaling it', () => {
    const args = conversionArgs(WEB_PNG_RECIPE, '/tmp/a/in.bmp', '/tmp/a/out.png');
    expect(args.slice(8)).toEqual([
      '-i',
      '/tmp/a/in.bmp',
      '-map',
      '0:v:0',
      '-map_metadata',
      '-1',
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-pred',
      'mixed',
      '-f',
      'image2',
      '-update',
      '1',
      '-y',
      '/tmp/a/out.png',
    ]);
    expect(args.some((arg) => /^-(vf|s|pix_fmt|filter)/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-png-1']).toBe(WEB_PNG_RECIPE);
  });

  test('refuses a recipe it does not know', () => {
    expect(() => conversionArgs({ ...BEMUSE_OGG_RECIPE, recipeId: 'nope' }, 'a', 'b')).toThrow(/No such recipe/);
    expect(CONVERSION_RECIPES['bemuse-ogg-1']).toBe(BEMUSE_OGG_RECIPE);
  });
});

describe('inputExtensionOf', () => {
  test('keeps a plain extension and falls back to bin for anything else', () => {
    expect(inputExtensionOf('song/Kick.WAV')).toBe('wav');
    expect(inputExtensionOf('song/noext')).toBe('bin');
    expect(inputExtensionOf('song/.hidden')).toBe('bin');
    expect(inputExtensionOf('song/x.w$v')).toBe('bin');
    expect(inputExtensionOf('a.b/c')).toBe('bin');
  });
});

describe('conversionBatchArgs', () => {
  test('names every input first and then each output by its input, with the arguments it has alone', () => {
    const args = conversionBatchArgs([
      {
        input: '/d/in0.wav',
        outputs: [
          { recipe: WEB_OPUS_RECIPE, output: '/d/out0_0.opus' },
          { recipe: BEMUSE_OGG_RECIPE, output: '/d/out0_1.ogg' },
        ],
      },
      { input: '/d/in1.bmp', outputs: [{ recipe: WEB_PNG_RECIPE, output: '/d/out1_0.png' }] },
    ]);
    const input = (path: string) => ['-protocol_whitelist', 'file', '-threads', '1', '-i', path];
    const alone = (recipe: typeof WEB_OPUS_RECIPE, index: number, output: string) =>
      conversionArgs(recipe, 'in', output)
        .slice(10)
        .map((arg) => arg.replace(/^0:/, `${index}:`));
    expect(args).toEqual([
      '-hide_banner',
      '-nostdin',
      '-loglevel',
      'error',
      ...input('/d/in0.wav'),
      ...input('/d/in1.bmp'),
      ...alone(WEB_OPUS_RECIPE, 0, '/d/out0_0.opus'),
      ...alone(BEMUSE_OGG_RECIPE, 0, '/d/out0_1.ogg'),
      ...alone(WEB_PNG_RECIPE, 1, '/d/out1_0.png'),
    ]);
    expect(alone(WEB_PNG_RECIPE, 1, 'o').slice(0, 2)).toEqual(['-map', '1:v:0']);
  });

  test('is the single conversion for one input and one recipe', () => {
    expect(conversionBatchArgs([{ input: 'a', outputs: [{ recipe: WEB_WEBP_RECIPE, output: 'b' }] }])).toEqual(
      conversionArgs(WEB_WEBP_RECIPE, 'a', 'b'),
    );
  });
});

describe('SOUND_FONT_SFE_RECIPE', () => {
  test('compresses at the quality the default SoundFont is built with, in the video Container', () => {
    expect(SOUND_FONT_SFE_RECIPE.parameters['quality']).toBe(DEFAULT_SOUND_FONT.vorbisQuality);
    expect(SOUND_FONT_SFE_RECIPE.outputExtension).toBe('sfe');
    expect(CONVERSION_RECIPES['soundfont-sfe-vorbis-2']).toBe(SOUND_FONT_SFE_RECIPE);
    expect(DETACHED_RECIPE_IDS).toEqual(new Set(['web-vp9-1', 'soundfont-sfe-vorbis-2', 'preview-ogg-1']));
  });
});

describe('PREVIEW_OGG_RECIPE', () => {
  test('writes 30 seconds of Ogg Vorbis, in the video Container', () => {
    expect(PREVIEW_OGG_RECIPE).toMatchObject({
      outputExtension: 'ogg',
      mediaType: 'audio/ogg',
      parameters: { codec: 'libvorbis', quality: 4, seconds: 30 },
    });
    expect(CONVERSION_RECIPES['preview-ogg-1']).toBe(PREVIEW_OGG_RECIPE);
    expect(DETACHED_RECIPE_IDS.has(PREVIEW_OGG_RECIPE.recipeId)).toBe(true);
  });
});
