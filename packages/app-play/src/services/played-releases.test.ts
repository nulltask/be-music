import { describe, expect, test } from 'vite-plus/test';
import {
  forgetPlayedRelease,
  MAX_PLAYED_RELEASES,
  parsePlayedReleases,
  readPlayedReleases,
  rememberPlayedRelease,
  withPlayedRelease,
  withoutPlayedRelease,
  type PlayedRelease,
} from './played-releases.ts';

const release = (n: number): PlayedRelease => ({
  manifestURL: `https://registry.example/releases/${n}/manifest.json`,
  trackId: `track-${n}`,
  title: `Song ${n}`,
  artist: 'Artist',
});

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

describe('played releases', () => {
  test('parses only well-formed entries, one per track, up to the limit', () => {
    const many = Array.from({ length: MAX_PLAYED_RELEASES + 5 }, (_, i) => release(i));
    expect(parsePlayedReleases(many)).toHaveLength(MAX_PLAYED_RELEASES);
    expect(parsePlayedReleases([release(1), { ...release(1), title: 'Again' }, { trackId: 'x' }, null])).toEqual([
      release(1),
    ]);
    expect(parsePlayedReleases('nope')).toEqual([]);
  });

  test('puts the latest first and replaces an earlier play of its track', () => {
    const played = withPlayedRelease([release(1), release(2)], { ...release(2), title: 'Newer' });
    expect(played.map((entry) => entry.title)).toEqual(['Newer', 'Song 1']);
    expect(withoutPlayedRelease(played, 'track-1').map((entry) => entry.trackId)).toEqual(['track-2']);
  });

  test('remembers and forgets in storage', () => {
    const store = memory();
    rememberPlayedRelease(release(1), store);
    rememberPlayedRelease(release(2), store);
    expect(readPlayedReleases(store).map((entry) => entry.trackId)).toEqual(['track-2', 'track-1']);
    forgetPlayedRelease('track-2', store);
    expect(readPlayedReleases(store)).toEqual([release(1)]);
  });
});
