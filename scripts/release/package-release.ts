export interface ReleasablePackageJSON {
  name: string;
  version: string;
  private?: boolean;
}

/**
 * Whether a package gets a GitHub Release: its version moved since the base, and it is not private. Private packages
 * (the web player, the Scoreboard) are versioned by Changesets but never tagged (`privatePackages.tag: false` in
 * .changeset/config.json), so they get no release either.
 */
export function shouldReleasePackage(current: ReleasablePackageJSON, base: ReleasablePackageJSON | null): boolean {
  if (current.private === true) {
    return false;
  }
  return base?.version !== current.version;
}

/** One package's GitHub Release, as the Release workflow passes it from the job that resolves it to the one that publishes it. */
export interface PackageRelease {
  packageSlug: string;
  packageName: string;
  packageDir: string;
  version: string;
  tagName: string;
  releaseTitle: string;
  notes: string;
  isSEAPackage: boolean;
  archiveBaseName: string;
}

/**
 * The outputs of the job that resolves the releases: which executables to build, and their versions. The releases
 * themselves carry the changelogs, so they travel as a file: a job that reads an output through an environment variable
 * cannot start once the value passes 128 KiB, the most Linux takes for one variable.
 */
export function releaseJobOutputs(releases: readonly PackageRelease[]): Record<string, string> {
  const player = releases.find((release) => release.packageSlug === 'player-terminal');
  const audioRenderer = releases.find((release) => release.packageSlug === 'chart-audio-renderer');
  return {
    has_releases: String(releases.length > 0),
    has_sea_releases: String(releases.some((release) => release.isSEAPackage)),
    release_player_tui: String(player !== undefined),
    release_audio_renderer: String(audioRenderer !== undefined),
    player_tui_version: player?.version ?? '',
    audio_renderer_version: audioRenderer?.version ?? '',
  };
}
