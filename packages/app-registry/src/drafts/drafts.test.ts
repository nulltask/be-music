import { describe, expect, test } from 'vite-plus/test';
import { changesPreparation, packageReleaseVisibilities } from './drafts.ts';

describe('changesPreparation', () => {
  const rights = { webPlayback: true, originalDownload: false, derivatives: false, bemuseDistribution: false };

  test('ignores what applies at publishing: the visibility and the Package permission', () => {
    const before = { track: { title: 'A', artist: 'B' }, rights, releaseVisibility: 'private' as const };
    expect(
      changesPreparation(before, {
        track: { artist: 'B', title: 'A' },
        rights: { ...rights },
        releaseVisibility: 'public',
        publicPackageAllowed: true,
      }),
    ).toBe(false);
  });

  test('sees a change to the track information or the rights', () => {
    expect(changesPreparation({ track: { title: 'A' }, rights }, { track: { title: 'B' }, rights })).toBe(true);
    expect(changesPreparation({ track: { title: 'A' } }, { track: { title: 'A', genre: 'C' } })).toBe(true);
    expect(changesPreparation({ rights }, { rights: { ...rights, derivatives: true } })).toBe(true);
  });
});

describe('packageReleaseVisibilities', () => {
  test('lets a public Package list public releases only, and an unlisted one unlisted releases too', () => {
    expect(packageReleaseVisibilities('public')).toEqual(['public']);
    expect(packageReleaseVisibilities('unlisted')).toEqual(['public', 'unlisted']);
  });
});
