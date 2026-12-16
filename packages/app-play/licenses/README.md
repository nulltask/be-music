[日本語](./README.ja.md)

# License texts for packages that ship none

The Help's **Acknowledgements** list shows each bundled package's own `LICENSE` file. These packages publish none to npm, so
their text is kept here, taken from their upstream repositories, and used in its place. A file is named after the
package with `/` replaced by `__` (`@ffmpeg/core` → `@ffmpeg__core.txt`).

| Package                          | Source                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `@ffmpeg/core`                   | GPL-2.0 (the build's license), with where its corresponding source is                                                                 |
| `@ffmpeg/ffmpeg`, `@ffmpeg/util` | [ffmpegwasm/ffmpeg.wasm `LICENSE`](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/LICENSE)                                       |
| `@pixi/colord`                   | [pixijs/colord `LICENSE.md`](https://github.com/pixijs/colord/blob/master/LICENSE.md)                                                 |
| `signalsmith-stretch`            | [Signalsmith-Audio/signalsmith-stretch `LICENSE.txt`](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/LICENSE.txt) |

When a package starts shipping its own `LICENSE`, that file is used and the copy here can go.

The list also shows what the player uses that is not an npm package: the default SoundFont of KaleidBeat `.bmd` charts, GeneralUser GS, with the license text in [`packages/audio-synth/licenses/GeneralUser-GS.txt`](../../audio-synth/licenses/GeneralUser-GS.txt) (`assets` in `vite.config.ts`).
