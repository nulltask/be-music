import { describe, expect, test } from 'vite-plus/test';
import { changesPreparation } from './drafts.ts';

describe('changesPreparation', () => {
  const rights = { webPlayback: true, originalDownload: false, derivatives: false, bemuseDistribution: false };

  test('ignores what applies at publishing: the visibility and the Compilation permission', () => {
    const before = { track: { title: 'A', artist: 'B' }, rights, releaseVisibility: 'private' as const };
    expect(
      changesPreparation(before, {
        track: { artist: 'B', title: 'A' },
        rights: { ...rights },
        releaseVisibility: 'public',
        publicCompilationAllowed: true,
      }),
    ).toBe(false);
  });

  test('sees a change to the track information or the rights', () => {
    expect(changesPreparation({ track: { title: 'A' }, rights }, { track: { title: 'B' }, rights })).toBe(true);
    expect(changesPreparation({ track: { title: 'A' } }, { track: { title: 'A', genre: 'C' } })).toBe(true);
    expect(changesPreparation({ rights }, { rights: { ...rights, derivatives: true } })).toBe(true);
  });
});
