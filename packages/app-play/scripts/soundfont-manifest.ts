// What `sync-soundfont.ts` records about the default SoundFont it uploaded, and how it tells that the bucket already
// has the build the code asks for. Pure, so it is tested without a bucket.

/** The parts of `DEFAULT_SOUND_FONT` (`@be-music/audio-synth`) that identify a build. */
export interface SoundFontBuild {
  readonly fileName: string;
  readonly recipe: string;
  readonly source: { readonly sha256: string };
}

/** The `soundfont.manifest` object of the bucket. */
export interface SoundFontManifest {
  fileName: string;
  recipe: string;
  sourceSHA256: string;
  /** The uploaded file's size and SHA-256, for whoever inspects the bucket; not compared. */
  bytes?: number;
  sha256?: string;
}

/** The manifest fields a build is compared by. */
export function soundFontManifest(build: SoundFontBuild): SoundFontManifest {
  return { fileName: build.fileName, recipe: build.recipe, sourceSHA256: build.source.sha256 };
}

/**
 * Whether the bucket whose manifest is `remote` already holds `build`: the same file name, recipe and source. The
 * built bytes are not compared, as the encoder's output varies with its version.
 */
export function isSoundFontCurrent(remote: unknown, build: SoundFontBuild): boolean {
  if (typeof remote !== 'object' || remote === null) return false;
  const manifest = remote as Partial<SoundFontManifest>;
  const wanted = soundFontManifest(build);
  return (
    manifest.fileName === wanted.fileName &&
    manifest.recipe === wanted.recipe &&
    manifest.sourceSHA256 === wanted.sourceSHA256
  );
}
