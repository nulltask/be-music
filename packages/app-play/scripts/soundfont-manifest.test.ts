import { expect, test } from 'vite-plus/test';
import { isSoundFontCurrent, soundFontManifest } from './soundfont-manifest.ts';

const build = { fileName: 'font-q5.sfe', recipe: 'font 1; SFe; libvorbis q5', source: { sha256: 'abc' } };

test('records what identifies a build', () => {
  expect(soundFontManifest(build)).toEqual({
    fileName: 'font-q5.sfe',
    recipe: 'font 1; SFe; libvorbis q5',
    sourceSHA256: 'abc',
  });
});

test('a bucket is current only when its manifest names the same file, recipe and source', () => {
  expect(isSoundFontCurrent({ ...soundFontManifest(build), bytes: 1, sha256: 'x' }, build)).toBe(true);
  expect(isSoundFontCurrent(null, build)).toBe(false);
  expect(isSoundFontCurrent('font-q5.sfe', build)).toBe(false);
  expect(isSoundFontCurrent({ ...soundFontManifest(build), recipe: 'font 1; SFe; libvorbis q6' }, build)).toBe(false);
  expect(isSoundFontCurrent({ ...soundFontManifest(build), sourceSHA256: 'def' }, build)).toBe(false);
  expect(isSoundFontCurrent({ ...soundFontManifest(build), fileName: 'other.sfe' }, build)).toBe(false);
});
