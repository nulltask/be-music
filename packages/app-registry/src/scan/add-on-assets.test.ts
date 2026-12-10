import type { Profile } from '@be-music/registry-schema';
import { expect, test } from 'vite-plus/test';
import { addOnAssetLookup } from './add-on-assets.ts';

const blob = {
  sha256: 'a'.repeat(64),
  size: 10,
  mediaType: 'audio/ogg',
  url: '/releases/main/files/parent',
};
const profile: Profile = {
  id: 'main-web',
  kind: 'optimized',
  chartIds: [],
  requiredCapabilities: ['bms', 'dp', 'audio-opus'],
  assets: [
    { sourcePath: 'main/audio/Kick.wav', blob },
    { sourcePath: 'main/one/snare.wav', blob },
    { sourcePath: 'main/two/snare.wav', blob },
  ],
};

test('matches exact paths and unique suffixes and leaves ambiguous paths unresolved', () => {
  const lookup = addOnAssetLookup({ profiles: [profile] })!;
  expect(lookup.lookup('Main\\One\\snare.wav')).toBe('Main/One/snare.wav');
  expect(lookup.lookup('audio/kick.wav')).toBe('audio/kick.wav');
  expect(lookup.lookup('snare.wav')).toBeUndefined();
  expect(lookup.lookup('../kick.wav')).toBeUndefined();
  expect(lookup.selected(new Set(['audio/kick.wav']))).toEqual({
    files: [{ path: 'audio/kick.wav', size: blob.size, sha256: blob.sha256 }],
    inherited: {
      assets: { 'audio/kick.wav': { blob, sourcePath: 'audio/kick.wav' } },
      bundles: [],
      capabilities: ['audio-opus'],
    },
  });
});
