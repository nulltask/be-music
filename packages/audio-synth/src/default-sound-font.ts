/**
 * The SoundFont Be-Music plays a `.bmd` chart with when the chart brings none: GeneralUser GS by S. Christian Collins,
 * the font KaleidBeat ships. Be-Music serves it rewritten as an SFe bank with Ogg Vorbis samples
 * (`scripts/build-soundfont.ts`); the font is not part of this package or of the repository.
 */
export interface DefaultSoundFont {
  /** The file name the font is served and cached under. It changes whenever the recipe does. */
  readonly fileName: string;
  /** The path the Player serves the font at, on its own origin. */
  readonly servedPath: string;
  /** The address the Node players fetch the font from when they have no copy. */
  readonly url: string;
  /** What the served file was made from and how: a new value means a new file. */
  readonly recipe: string;
  /** The quality FFmpeg's libvorbis encodes the samples at. */
  readonly vorbisQuality: number;
  /** The release the served file is built from. */
  readonly source: {
    readonly name: string;
    /** Where the build fetches it: the author's repository, at a fixed commit. */
    readonly url: string;
    readonly sha256: string;
    readonly bytes: number;
  };
  /** Where the font's licence is kept in this repository. */
  readonly license: string;
}

export const DEFAULT_SOUND_FONT: DefaultSoundFont = {
  fileName: 'GeneralUser-GS-2.0.3-vorbis-q5.sfe',
  servedPath: '/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe',
  url: 'https://play.be-music.app/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe',
  recipe: 'GeneralUser GS 2.0.3; SFe; libvorbis q5',
  vorbisQuality: 5,
  source: {
    name: 'GeneralUser GS 2.0.3',
    url: 'https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/684543d5e5efaef08d02be50dcda8d552478fa60/GeneralUser-GS.sf2',
    sha256: '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe',
    bytes: 32_319_396,
  },
  license: 'packages/audio-synth/licenses/GeneralUser-GS.txt',
};
