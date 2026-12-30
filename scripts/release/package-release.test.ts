import { describe, expect, it } from 'vite-plus/test';
import { releaseJobOutputs, shouldReleasePackage, type PackageRelease } from './package-release.ts';

describe('shouldReleasePackage', () => {
  it('releases a public package whose version moved, or that is new', () => {
    expect(
      shouldReleasePackage(
        { name: '@be-music/chart-parser', version: '0.4.0' },
        { name: '@be-music/chart-parser', version: '0.3.0' },
      ),
    ).toBe(true);
    expect(shouldReleasePackage({ name: '@be-music/chart-parser', version: '0.1.0' }, null)).toBe(true);
  });

  it('skips a package whose version did not move', () => {
    expect(
      shouldReleasePackage(
        { name: '@be-music/chart-parser', version: '0.3.0' },
        { name: '@be-music/chart-parser', version: '0.3.0' },
      ),
    ).toBe(false);
  });

  it('never releases a private package', () => {
    expect(
      shouldReleasePackage(
        { name: '@be-music/app-play', version: '0.6.0', private: true },
        { name: '@be-music/app-play', version: '0.5.0', private: true },
      ),
    ).toBe(false);
  });
});

describe('releaseJobOutputs', () => {
  const release = (packageSlug: string, version: string, isSEAPackage: boolean): PackageRelease => ({
    packageSlug,
    packageName: `@be-music/${packageSlug}`,
    packageDir: `packages/${packageSlug}`,
    version,
    tagName: `@be-music/${packageSlug}@${version}`,
    releaseTitle: `@be-music/${packageSlug}@${version}`,
    notes: 'A changelog entry.\n'.repeat(10_000),
    isSEAPackage,
    archiveBaseName: '',
  });

  it('names the executables to build and their versions', () => {
    expect(
      releaseJobOutputs([release('chart-parser', '0.4.0', false), release('player-terminal', '0.7.0', true)]),
    ).toEqual({
      has_releases: 'true',
      has_sea_releases: 'true',
      release_player_tui: 'true',
      release_audio_renderer: 'false',
      player_tui_version: '0.7.0',
      audio_renderer_version: '',
    });
  });

  it('says so when nothing is released', () => {
    expect(releaseJobOutputs([])).toMatchObject({ has_releases: 'false', has_sea_releases: 'false' });
  });

  it('stays short however long the changelogs are', () => {
    const outputs = releaseJobOutputs([
      release('chart-audio-renderer', '0.5.0', true),
      release('player-terminal', '0.7.0', true),
    ]);
    expect(Object.values(outputs).every((value) => value.length < 100)).toBe(true);
  });
});
