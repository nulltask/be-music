import { describe, expect, test } from 'vite-plus/test';
import { notePlayedRelease, type PlayedReleaseNoteDeps } from './played-release-note.ts';
import type { PlayedRelease } from './played-releases.ts';
import type { LibraryAnswer, LibrarySubscription } from './registry-library.ts';

const REGISTRY = 'https://registry.be-music.app';
const MANIFEST = `${REGISTRY}/v0/distributions/d/releases/1/manifest`;
const TRACK = '0d1f6a1e-1f3c-4b5a-9d2e-7c8b9a0f1e2d';

function deps(options: {
  issuer?: string;
  subscriptions?: LibraryAnswer<LibrarySubscription[]>;
  unreadable?: boolean;
}) {
  const remembered: PlayedRelease[] = [];
  const forgotten: string[] = [];
  const value: PlayedReleaseNoteDeps = {
    readSummary: async (manifestURL) => {
      if (options.unreadable) throw new Error('no manifest');
      return { manifestURL, issuer: options.issuer ?? REGISTRY, trackId: TRACK, title: 'Song', artist: 'Artist' };
    },
    fetchSubscriptions: async () => options.subscriptions ?? { ok: true, value: [] },
    remember: (played) => remembered.push(played),
    forget: (trackId) => forgotten.push(trackId),
  };
  return { value, remembered, forgotten };
}

const followed: LibrarySubscription = {
  type: 'track',
  id: TRACK,
  name: 'Song',
  catalogURL: `${REGISTRY}/v0/catalogs/track/${TRACK}`,
  subscribedAt: '2026-12-14T00:00:00.000Z',
};

describe('notePlayedRelease', () => {
  test('keeps a release whose track is not in the library', async () => {
    const { value, remembered, forgotten } = deps({});
    await notePlayedRelease(MANIFEST, REGISTRY, value);
    expect(remembered).toEqual([{ manifestURL: MANIFEST, trackId: TRACK, title: 'Song', artist: 'Artist' }]);
    expect(forgotten).toEqual([]);
  });

  test('keeps it while signed out, to add after signing in', async () => {
    const { value, remembered } = deps({ subscriptions: { ok: false, failure: 'sign-in-required' } });
    await notePlayedRelease(MANIFEST, REGISTRY, value);
    expect(remembered).toHaveLength(1);
  });

  test('drops the track the library has, as after the play dialog added it', async () => {
    const { value, remembered, forgotten } = deps({ subscriptions: { ok: true, value: [followed] } });
    await notePlayedRelease(MANIFEST, REGISTRY, value);
    expect(remembered).toEqual([]);
    expect(forgotten).toEqual([TRACK]);
  });

  test('keeps nothing from another site or an unreadable manifest', async () => {
    const other = deps({ issuer: 'https://registry.example.org' });
    await notePlayedRelease(MANIFEST, REGISTRY, other.value);
    const unreadable = deps({ unreadable: true });
    await notePlayedRelease(MANIFEST, REGISTRY, unreadable.value);
    expect([...other.remembered, ...other.forgotten, ...unreadable.remembered]).toEqual([]);
  });
});
