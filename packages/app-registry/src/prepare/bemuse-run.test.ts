import { describe, expect, test } from 'vite-plus/test';
import { MAX_CONVERSION_INPUT_BYTES } from '../convert/recipes.ts';
import { bemuseSkipReason, bemuseSoundSources } from './bemuse-run.ts';

const files = new Map([
  ['a.ogg', { sha256: 'a', size: 1 }],
  ['b.wav', { sha256: 'b', size: 2 }],
  ['c.wav', { sha256: 'c', size: 3 }],
]);
const sounds = [...files.keys()].map((sourcePath) => ({ name: `${sourcePath[0]}.ogg`, sourcePath }));

test('bemuseSoundSources takes an Ogg file and a made conversion as they are, and converts the rest', () => {
  expect(bemuseSoundSources(sounds, files, new Map([['b', { sha256: 'b-ogg', size: 9 }]]))).toEqual([
    { name: 'a.ogg', from: 'blob', sha256: 'a', size: 1 },
    { name: 'b.ogg', from: 'blob', sha256: 'b-ogg', size: 9 },
    { name: 'c.ogg', from: 'conversion', path: 'c.wav', sha256: 'c', size: 3 },
  ]);
});

describe('bemuseSkipReason', () => {
  const reason = (
    allowed: { derivatives: boolean; converter: boolean },
    plan: { charts: unknown[]; sounds: { name: string; sourcePath: string }[] } = { charts: [{}], sounds },
    listed: ReadonlyMap<string, { sha256: string; size: number }> = files,
  ) => bemuseSkipReason(plan, listed, bemuseSoundSources(plan.sounds, listed), allowed);

  test('says why no export is made', () => {
    const all = { derivatives: true, converter: true };
    expect(reason(all)).toBeUndefined();
    expect(reason(all, { charts: [], sounds: [] })).toBe('no-charts');
    expect(reason({ derivatives: false, converter: true })).toBe('conversion-not-allowed');
    expect(reason({ derivatives: true, converter: false })).toBe('no-converter');
    const large = new Map([...files, ['a.ogg', { sha256: 'a', size: MAX_CONVERSION_INPUT_BYTES + 1 }]]);
    expect(reason(all, undefined, large)).toBe('sound-too-large');
  });

  test('needs no conversion where every sound is Ogg already', () => {
    const ogg = { charts: [{}], sounds: [sounds[0]!] };
    expect(reason({ derivatives: false, converter: false }, ogg)).toBeUndefined();
  });
});
