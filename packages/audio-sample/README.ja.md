[English version](./README.md)

# @be-music/audio-sample

譜面のサンプルパスを解決し、音声をデコードしてステレオ PCM に変換します。キー音を個別に取得するには `renderSingleSample`、譜面内でデコード結果を再利用するには `createSampleLoader` を使います。ファイルの検索には譜面ディレクトリ、`#PATH_WAV` の指定、コーデックのフォールバック順を使います。

## `.bmd` 譜面の合成音

`synthesizeChartBMDSounds(resolved, options)` は、KaleidBeat の `.bmd` 譜面に書かれたシンセサイザーの音を [`@be-music/audio-synth`](../audio-synth/README.ja.md) でレンダリングし、イベントごとに返します。合成音のない譜面では `undefined` を返します。SoundFont は、`baseDir` にある譜面の `#SOUNDFONT` のファイル、`soundFontPath`、既定の SoundFont の順に探します。

`loadDefaultSoundFontBytes()` は、既定の SoundFont をユーザーのキャッシュフォルダ（`resolveBeMusicCacheDir()`。`~/Library/Caches/be-music`、`%LOCALAPPDATA%\be-music\Cache`、`$XDG_CACHE_HOME/be-music` のいずれか）から読み、なければ初回にそこへダウンロードします。`BE_MUSIC_SOUNDFONT` で代わりに使うローカルのファイルを、`BE_MUSIC_SOUNDFONT_URL` で別のダウンロード元を指定できます。
