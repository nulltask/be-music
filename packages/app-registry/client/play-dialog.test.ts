import { describe, expect, test } from 'vite-plus/test';
import { followsInPlace, playRequestOf } from './play-dialog.ts';

const MANIFEST = 'https://registry.example/v0/distributions/0d1f6a1e-1f3c-4b5a-9d2e-7c8b9a0f1e2d/releases/1/manifest';
const PLAY_LINK = `https://play.example/?release=${encodeURIComponent(MANIFEST)}`;

describe('playRequestOf', () => {
  test('reads the release, the track and whether it is followed from a play link', () => {
    expect(playRequestOf({ href: PLAY_LINK, title: 'Song', following: false })).toEqual({
      manifestURL: MANIFEST,
      title: 'Song',
      following: false,
    });
    expect(playRequestOf({ href: PLAY_LINK, following: true })).toEqual({
      manifestURL: MANIFEST,
      title: '',
      following: true,
    });
  });

  test('takes no link that names no release', () => {
    expect(playRequestOf({ href: 'https://play.example/', following: false })).toBeUndefined();
    expect(playRequestOf({ href: 'https://play.example/?release=', following: false })).toBeUndefined();
    expect(playRequestOf({ href: 'not a URL', following: false })).toBeUndefined();
  });
});

describe('followsInPlace', () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  test('takes a plain click', () => {
    expect(followsInPlace(plain)).toBe(true);
  });
  test('leaves clicks that open the link elsewhere to the browser', () => {
    expect(followsInPlace({ ...plain, metaKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, ctrlKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, shiftKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, button: 1 })).toBe(false);
  });
});
