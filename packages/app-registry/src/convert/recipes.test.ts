import { describe, expect, test } from 'vite-plus/test';
import { BEMUSE_OGG_RECIPE, conversionArgs, CONVERSION_RECIPES, inputExtensionOf } from './recipes.ts';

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
