[English version](./README.md)

# @be-music/audio-synth

KaleidBeat の `.bmd` 譜面に書かれたシンセサイザーの音の定義や MIDI ファイルを、SoundFont でステレオ PCM にレンダリングします。ランタイムに依存しないパッケージで、ブラウザでも Node でも動き、レンダリングの結果は引数だけで決まります。

```ts
import { loadSoundBank, renderBMDSound } from '@be-music/audio-synth';
import { parseBMDSoundDefinition } from '@be-music/chart-model';

const soundBank = await loadSoundBank(fontBytes); // SF2, SF3 or SFe
const definition = parseBMDSoundDefinition('P0 N60 V100 G48');
if (definition !== undefined) {
  const sound = renderBMDSound(definition, { soundBank, sampleRate: 44100, bpm: 120 });
  // sound.left, sound.right: Float32Array; sound.sampleRate
}
```

- `loadSoundBank(bytes)` は SoundFont を読み込みます。SoundFont は数十 MB を保持するので、一度読み込んだものを使い回してください。
- `renderBMDSound(definition, options)` は、定義 1 つを、鍵を押してからリリースが終わるまでレンダリングします。`bpm` は音のオブジェクトを置いた位置の BPM で、ゲートとカーブの長さを決めます。
- `renderMIDIFile(bytes, options)` は、MIDI ファイル全体を、ファイル自身のテンポか、音の高さを変えずにその `rate` 倍の速さでレンダリングします。`yieldToHost` でホストへ制御を戻し、15 分（`MIDI_FILE_MAX_SECONDS`）で打ち切ります。
- `bmdTickSeconds(bpm)` と `curveValueAt(points, tick)` は、その内部で使っている補助関数です。1 tick は全音符の 1/192 です（`BMD_TICKS_PER_WHOLE_NOTE`）。
- `DEFAULT_SOUND_FONT` は、譜面が SoundFont を用意していないときに Be-Music が使う SoundFont の情報です。ファイル名、Player が配信するパス、ビルド元のリリースを持ちます。`@be-music/audio-synth/default-sound-font` からは、シンセサイザーを読み込まずに取得できます。

譜面に必要なレンダリングは `@be-music/chart-model` の `planBMDSynthesis` が列挙し、Node では `@be-music/audio-sample` の `synthesizeChartBMDSounds` が実行します。譜面の `#MIDIFILE` は、Node では `renderChartMIDIFile` がレンダリングします（[ADR 0069](../../docs/adr/0069-midi-file-background-sound.ja.md)）。定義の各文字の意味は [KaleidBeat の拡張](../../docs/research/kaleidbeat-extensions.ja.md#bmd-の合成)に、設計は [ADR 0057](../../docs/adr/0057-bmd-synthesis.ja.md) にあります。

## 既定の SoundFont

既定の SoundFont は、S. Christian Collins 氏の GeneralUser GS 2.0.3 を、サンプルを Ogg Vorbis にした SFe のバンクへ書き直したものです。このパッケージにもリポジトリにも含めず、デプロイのワークフローがビルドして Player の R2 バケットへアップロードします。手元でビルドするには、`ffmpeg` に `PATH` を通したうえで次を実行します。

```bash
node --conditions=source packages/audio-synth/scripts/build-soundfont.ts --input GeneralUser-GS.sf2 --output GeneralUser-GS-2.0.3-vorbis-q5.sfe
```

スクリプトは、固定したリリース（`DEFAULT_SOUND_FONT.source`）だけを受け付けます。SoundFont のライセンスは [`licenses/GeneralUser-GS.txt`](./licenses/GeneralUser-GS.txt) にあります。

## シンセサイザー

合成には [`spessasynth_core`](https://github.com/spessasus/spessasynth_core)（Apache-2.0）を使います。バージョンが変わると出力のサンプルが変わることがあるので、1 つのバージョンに固定しています。
