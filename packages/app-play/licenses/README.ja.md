[English](./README.md)

# LICENSE を同梱しないパッケージのライセンス本文

Help の **Acknowledgements** の一覧は、バンドルした各パッケージ自身の `LICENSE` ファイルを表示します。次のパッケージは npm に LICENSE を公開していないので、上流のリポジトリから取った本文をここに置き、代わりに使います。ファイル名はパッケージ名の `/` を `__` に置き換えたものです（`@ffmpeg/core` → `@ffmpeg__core.txt`）。

| パッケージ                       | 取得元                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `@ffmpeg/core`                   | GPL-2.0（ビルドのライセンス）と、対応するソースの入手先                                                                                  |
| `@ffmpeg/ffmpeg`、`@ffmpeg/util` | [ffmpegwasm/ffmpeg.wasm の `LICENSE`](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/LICENSE)                                       |
| `@pixi/colord`                   | [pixijs/colord の `LICENSE.md`](https://github.com/pixijs/colord/blob/master/LICENSE.md)                                                 |
| `signalsmith-stretch`            | [Signalsmith-Audio/signalsmith-stretch の `LICENSE.txt`](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/LICENSE.txt) |

パッケージが自分で `LICENSE` を同梱するようになったら、そちらを使うので、ここの写しは消せます。

一覧には、npm パッケージではないものも表示します。KaleidBeat の `.bmd` 譜面用の既定の SoundFont である GeneralUser GS で、ライセンスの本文は [`packages/audio-synth/licenses/GeneralUser-GS.txt`](../../audio-synth/licenses/GeneralUser-GS.txt) にあります（`vite.config.ts` の `assets`）。
