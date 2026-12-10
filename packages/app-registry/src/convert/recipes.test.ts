import { describe, expect, test } from 'vite-plus/test';
import {
  BEMUSE_OGG_RECIPE,
  conversionArgs,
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
      '128000',
      '-f',
      'ogg',
      '-y',
      '/tmp/a/out.opus',
    ]);
    expect(args.slice(0, 8)).toEqual(conversionArgs(BEMUSE_OGG_RECIPE, 'a', 'b').slice(0, 8));
    expect(args.some((arg) => /^-(af|ar|ac|filter)/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-opus-1']).toBe(WEB_OPUS_RECIPE);
    expect(WEB_OPUS_RECIPE).toMatchObject({ outputExtension: 'opus', mediaType: 'audio/ogg' });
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
      '6',
      '-quality',
      '100',
      '-f',
      'webp',
      '-y',
      '/tmp/a/out.webp',
    ]);
    expect(args.some((arg) => /^-(vf|s|pix_fmt|filter)/.test(arg))).toBe(false);
    expect(CONVERSION_RECIPES['web-webp-1']).toBe(WEB_WEBP_RECIPE);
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
