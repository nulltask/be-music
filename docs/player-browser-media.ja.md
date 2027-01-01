[English version](./player-browser-media.md)

# ブラウザープレイヤーの音声・BGA・録画

[ブラウザープレイヤーの概要](./player-browser.ja.md)

<details>
<summary>目次</summary>

- [Audio, BGA, recording](#audio-bga-recording)
  - [音声出力](#音声出力)
  - [音量の正規化](#音量の正規化)
  - [BGA の描画](#bga-の描画)
  - [録画とリザルト](#録画とリザルト)
  - [Scoreboard への送信](#scoreboard-への送信)
  - [BGA 動画の transcode](#bga-動画の-transcode)
  - [BGA カメラ](#bga-カメラ)
  - [オーディオサービス](#オーディオサービス)

</details>

## Audio, BGA, recording

### 音声出力

試聴とプレイ中の音声には Web Audio を使います。

- `@be-music/player-browser/audio` は platform audio session 用の helper を export します（engine 内部の `WebAudioSession` とは別物です）。`supportsSystemAudioSession`、`getSystemAudioSession`、`applySystemAudioSessionType` は `navigator.audioSession.type` を feature detection して設定し、`applySilentModePlayback(on)` はオンで `'playback'`、オフで `'auto'` を設定します。例外は握りつぶし、API がない環境では何もしません。`AudioContext` の作成・resume より前と、音声を unlock する gesture の中で呼んでください。
- 選曲画面の試聴は `#PREVIEW`（bmson では `info.preview_music`）を鳴らし、指定がなければ譜面そのものを鳴らします。カーソルが同じファイル（同じソース、譜面のフォルダー、パス。大文字小文字は区別しない）を指す別の譜面に移ったときは、試聴を最初からやり直さずに鳴らし続け、音量だけを新しい譜面の `#VOLWAV` に合わせます。同じ楽曲の譜面はたいてい同じファイルを指します。`#PREVIEW` の無い譜面も、鳴らしている譜面と同じ音になるなら同じように鳴らし続けます。同じフォルダーの譜面で、最初の数十秒に同じファイルを同じ時刻・切り出し・ボイス・音量で鳴らすなら、ノーツのレーンが違っても同じ音と見なします（ターミナル版のフォールバックのシグネチャと同じ考え方です）。試聴が鳴り終わった後は、そうした譜面に移ると最初から鳴らします。譜面の画像（`#BANNER`、`#STAGEFILE`、`#BACKBMP`）も同じようにファイル単位で持つので、そうした譜面の間を移っても読み込み直さず、表示したままにします。
- gameplay audio は既定の split topology で key、BGM、master compressor stage を分けます。
- `?compressor=legacy` は比較用に旧 single-compressor 構成を維持します。
- `?compressor=off` は player で compressor construction を無効化します。
- **Options → Audio → Compressor → Engine**（`PlaySessionOptions.audioCompressorEngine`）で、コンプレッサーを動かす方式を選びます。**Low latency**（既定）は先読みのない audio worklet で動かし、キー音は鳴り始めたサンプルのままバスを出ます。**Browser (look-ahead)** はブラウザーの `DynamicsCompressorNode` を使います。その固定 6 ms の pre-delay（Chromium、Firefox、WebKit 共通）のため、split 構成では 12 ms、legacy 構成では 6 ms 音が遅れます。パラメーターはどちらも同じで、低遅延方式は attack が通したピークを抑えるため、最後の段で full scale の手前にソフトクリップします。audio worklet のないブラウザーでは native のコンプレッサーを使います。
- **Options → Audio → Output buffer (next play)**（`PlaySessionOptions.audioOutputBuffer`）で、プレイ専用の context が音を作るバッファを選びます。**Standard**（既定）は `latencyHint: 'interactive'` を求めます。**Small** は `latencyHint: 0`、つまりブラウザーが出せるいちばん小さいバッファを求めます。macOS の Chromium ではバッファが 256 フレームから 128 フレームに半減し、`baseLatency` は 5.8 ms から 2.9 ms に、`outputLatency` は 24 ms から 16 ms に、実測の出力遅延は約 24 ms から約 18.5 ms に縮みます。3 ms 以上の hint では 256 フレームのままです。余裕が減るので、処理が重い瞬間にアンダーランすることがあります。約 1 分の負荷テスト用の譜面（2 秒のサンプルが常に 100 前後重なり、低遅延コンプレッサーはオン）では、譜面が鳴っている間はどちらのバッファもアンダーランしませんでした。Small では、プレイの読み込み中とリザルトへの切り替え時に、3〜11 ms のアンダーランが 1〜2 回起きました。オーディオサービスの system context は `interactive` のままなので、選曲画面やリザルト画面はこの影響を受けません。確かめたのは macOS の Chromium だけです。小さいバッファがないブラウザーでは、どちらの設定も同じ動きになります。
- beatoraja theme audio は Lua `main_state.audio_play` / `audio_loop` call、select BGM、navigation system sound、decide BGM、result jingle に同じ browser bundle lookup を使います。

### `.bmd` 譜面の合成音

KaleidBeat の `.bmd` 譜面は、音声ファイルの代わりにシンセサイザーの音として音を定義できます（[KaleidBeat の拡張](./research/kaleidbeat-extensions.ja.md#bmd-の合成)）。プレイは、サンプルをデコードしたあとでこれをレンダリングし（`chart/bmd-synthesis.ts`）、それぞれを `AudioBuffer` として、サンプルと同じバスで鳴らします。

- **SoundFont。** 譜面の `#SOUNDFONT` が指すファイルを、譜面のフォルダかアーカイブから読みます。なければ既定の SoundFont を、プレイヤー自身のオリジンの `/soundfont/` から取得します。取得したファイルは Service Worker が保存します（[プレイヤーのインストール](./player-browser.ja.md#プレイヤーのインストール)）。どちらも読み込めないときは、その音を鳴らさずにプレイを続け、警告をログに出します。
- **コード。** `@be-music/audio-synth` とシンセサイザーは、必要なプレイが初めて始まるときに読み込みます。ほかのプレイがダウンロードすることはありません。
- **レンダリング。** ロード画面を表示しているあいだに、メインスレッドで 12 ms ずつ区切って実行します。直前にプレイした譜面のレンダリング結果は保持するので、リトライでは再レンダリングしません。
- **テンポ。** **Keep pitch** では、ゲートかカーブを持つ音を、引き伸ばす代わりにプレイのテンポでレンダリングします。**Pitch follows tempo (LR2)** では、譜面の BPM でレンダリングした音を、サンプルと同じくプレイの速度で再生します。
- **音量の正規化**は、サンプルと合わせて測定します。
- プレビュー用のファイルがない譜面の選曲画面でのプレビューと、PRACTICE の小節の試聴でも、合成音をレンダリングします。

### `#MIDIFILE`

プレイは、譜面の `#MIDIFILE` が指す MIDI ファイルを、サンプルをデコードしているあいだにレンダリングし（`chart/midi-file.ts`）、終わるのを待ってから譜面を始めます。ファイルは、譜面の 0 秒から始まる 1 つの長い BGM として鳴ります。シーク、テンポ、NONSTOP のステージでの鳴り方は [ADR 0069](./adr/0069-midi-file-background-sound.ja.md) にあります。

- **SoundFont。** `.bmd` の音と同じです。SoundFont は、MIDI ファイルが見つかったときだけ探します。
- **レンダリング。** CPU 用の Worker プールで実行します。Worker がなければ、メインスレッドで短く区切って実行します。直前のプレイのファイルはデコード済みのサンプルと一緒に保持するので、リトライや同じ曲の別難易度では再レンダリングしません。
- **テンポ。** **Keep pitch** では、プレイのテンポでレンダリングします。**Pitch follows tempo (LR2)** では、サンプルと同じくプレイの速度で再生します。
- **音量の正規化**は、サンプルと合わせて測定します。
- **譜面のあと。** 譜面より長いファイルは、ほかの長い音と同じく、リザルト画面へ移るあいだも最長 30 秒鳴り続けます。
- **プレビュー。** プレビュー用のファイルがない譜面の選曲画面でのプレビューでは鳴らします。PRACTICE の小節の試聴では鳴らしません。

### 音量の正規化

**Options → Audio → Loudness normalization (next play)**（`PlaySessionOptions.loudnessNormalization`、既定はオフ）は、譜面ごとに 1 つの固定ゲインで鳴らします。AUTO プレイのミックスを −18 LUFS（ReplayGain 2.0）にするゲインで、ミックスのトゥルーピークは −3 dBTP 以下に保ち、上げ幅は最大 +12 dB です。プレイの読み込み中に、プレイと同じ音声経路でミックスをオフラインでレンダリングし、Be-Music 自身の BS.1770 の測定器で測ります。測定値は譜面ごとに保存し、譜面はゲインが決まってから始まります。**Loudness offset (dB)** で目標を −12〜+12 dB 動かせます。

ゲイン、解析用のミックス、測定器、測定値の保存、読み込みの進捗、ホスト向け API は [音量の正規化](./loudness-normalization.ja.md) に定めています。

### 出力遅延の補正

スピーカーは、`AudioContext.currentTime` が進んだ時刻の音を少し遅れて鳴らします。遅れは context の処理遅延とデバイスの出力遅延の合計で、有線なら数ミリ秒、Bluetooth では 100 ミリ秒を超えることもあります。判定、プレイフィールド、BGM の予約はどれも `currentTime` で動くので、補正しないと、ノーツが判定ラインに来て判定上ちょうどになる瞬間が、音が聴こえるよりその分だけ早くなります。

**Options → Audio → Latency compensation (next play)**（`PlaySessionOptions.outputLatencyCompensation`）の既定は **Off** です。**Auto** にすると、プレイの開始を待つ間に遅延を測り、判定とプレイフィールドの時計をその分だけ `currentTime` より遅らせます。

- **測定**（`runtime/output-latency.ts`）: プレイ開始のゲートまで 23 ms ごとに、`currentTime` がスピーカーで鳴っている時刻よりどれだけ先にあるかを `AudioContext.getOutputTimestamp()` から読みます。context にまだタイムスタンプがないときは `baseLatency + outputLatency` を使います。直近 64 回の中央値を 0〜500 ms に収めて使います。どちらも返さないブラウザーでは補正しません。
- **時計**: エンジンのオーディオセッションは、出力の時計（`getClockState().outputSeconds`）を `currentTime` よりその分だけ遅らせて返し、プレイフィールドも同じ時計で描きます。入力の時刻も同じ時計で決まるので、聴こえる音に合わせて押した鍵盤はちょうどと判定されます。
- **音**: 音の予約は `currentTime` のままです。エンジンが自分の時計の時刻 `t` に予約した音は、context の時刻 `t` に出力され、時計が `t` を指すときに聴こえます。譜面は遅延の分だけ遅れて始まり（`chartStartDelayMs`）、最初の音が過去に予約されることはありません。
- **固定**: 遅延はプレイの開始時に一度だけ読み、プレイ中は変えません。デバイスの報告値が変わってもノーツは飛びません。デバイスを替えた場合は次のプレイから反映されます。
- **通知**: プレイは開始時に、測った値と補正に使った値を `PlaySessionOptions.onOutputLatency`（ホスト API では `on.outputLatency`）に渡します。補正が Off でも測ります。オプションの下の **Output latency (last play)** にその値を、**Output latency (now)** にオーディオサービスのいまの遅延を表示します。後者は Options ダイアログを開いている間だけ 50 ms ごとに読みます（`@be-music/player-browser/audio` の `createOutputLatencySampler` と `readOutputLatencySeconds`）。表示のためだけの値で、プレイ中のプレイには影響しません。

補正で動かせないものもあります。キー音は鍵盤を押してから遅延の分だけ遅れて鳴り、画面側の遅延（1〜2 フレーム）は測りません。**Off** では時計を `currentTime` のまま動かします。

二つの設定は、どちらの組み合わせを合わせるかが違います。遅延を L とすると、次のようになります。

|                                | Off（既定）  | Auto           |
| ------------------------------ | ------------ | -------------- |
| プレイフィールドに対する BGM   | L 遅れる     | そろう         |
| BGM に対する自分のキー音       | そろう       | L 遅れる       |
| 聴こえる音に合わせて押した鍵盤 | L 遅れと判定 | ちょうどと判定 |

LR2 と beatoraja はどちらも低遅延のネイティブ音声で鳴らすので、出力遅延を補正しません。残りのずれは、プレイヤーが判定タイミングで調整します。Be-Music も既定ではこれに従い、プレイフィールドを見て叩くプレイヤーにはキー音が BGM とそろって聴こえます。キー音が BGM より遅れると、20〜30 ms でも上級者は早めに叩くようになります。Auto は耳で叩く場合や、Bluetooth のように遅延が大きい場合に向きます。リプレイは補正後の譜面時刻で入力を記録するので、リプレイの再判定は遅延に左右されません。

### BGA の描画

- BGA は chart BGA event が参照する still image と video asset を扱います。
- BGA rect（LR2 の `#DST_BGA`、beatoraja の `bga`、built-in frame）はいずれも 256x256 の BMS キャンバスとして扱います。長辺 256 px 以下の静止画は等倍のまま X 軸中央・上詰めで黒地の上に置き、それより大きい画像と動画は rect いっぱいに描きます（[フォーマット互換性](./format-compat-bms.ja.md#217-bga)）。
- default family は LR2 skin と同じ chart BGA layer stack を built-in BGA frame 内に描画します。
- BMS rendering は `#BGAxx` の部分領域、EXBMP 静止画・不透明動画の透過色、面ごとの A1〜A4 ARGB、キー入力連動 A5 SWBGA を反映します。SWBGA は透過色付き動画の切り出しと NONSTOP のリソース変換にも対応します。選択と表示はステージ境界で終了し、アニメーションと動画の時計は FIT に合わせます。[BMS 対応範囲](bms-spec.ja.md)を参照してください。
- 譜面自身の動画は BGA と一緒に読み込み（`chart/play-bga.ts`）、`placeChartVideo` で重ね順に加えます。`#VIDEOFILE` はすべての画像の下の面に、`#MOVIE` は静止画のベース画像の代わりに置きます。`#VIDEOf/s` と `#VIDEODLY` に必要なフレームレートは `media/video-frame-rate.ts` が調べます。`#VIDEOCOLORS` の減色は透過色付き動画と同じ処理で、フレームごとに行います。WebGL2 が使えれば GPU で、使えなければ CPU で処理します。挙動は [ADR 0073](./adr/0073-chart-video-headers.ja.md) に定義します。
- bmson の BGA は `bga.bga_events`、`bga.layer_events`、`bga.poor_events` を使います。BMS のレイヤーでは黒いピクセルを透明にし、bmson のレイヤーではそのまま描画します。
- ブラウザが再生できない BGA 動画（`.wmv`、`.avi`、`.mpg` など）は、ffmpeg.wasm と single-threaded の `@ffmpeg/core` で H.264 に transcode し、transcode の途中から再生を始めます（[BGA 動画の transcode](#bga-動画の-transcode)）。現在の 0.12.x の multithreaded core は libx264 でクラッシュするため含めていません。BGA 動画の音声はいずれにしても扱いません。

### 録画とリザルト

- 譜面が最後まで進むと、少し待ってからリザルト画面を開きます。すでに鳴っている音は画面が切り替わった後も続きます。
- **毎回プレイを録画** をオンにすると、プレイごとに MP4 または WebM を自動でダウンロードします。**録画のリザルト表示時間（秒）** で、演出後からフェードアウトの終わりまでの時間を指定します。既定は 3 秒です。0 秒にすると、演出が終わった時点で録画を終了します。保存が終わるまで画面にはリザルトが残ります。Native スキンで録画するときは、プレイ画面とリザルト画面に Synesthesia が適用されます。
- リプレイの記録・ダウンロード・再生は [リプレイ仕様](./replay.ja.md) を参照してください。

### Scoreboard への送信

手動プレイの結果を送るには、Options の Scoreboard で「Submit to Scoreboard」をオンにします。既定ではオフです。リプレイの自動保存と同じく、プレイ開始時の設定が適用されます。送信にはログインが必要で、ゲストアカウントも使えます。

送信するプレイは「Submit when」で選びます。この設定もプレイ開始時に確定します。

- 「EX-SCORE improves (first play always)」が既定です。同等以上のプレイを Scoreboard が持っているとわかっているときだけ、送信を見送ります。ブラウザーは、Scoreboard が受け付けた EX-SCORE の最高を、アカウント、譜面、プレイした判定ルール、ランキングの区分（アシストなし、アシストあり、順位なし）ごとに記録します。送信を待っている、より高いプレイも数えます。ローカルの自己ベストは使いません。ログインする前や送信をオンにする前の記録など、Scoreboard に届いていないことがあるためです。ほかのブラウザーのように記録がない場合は送ります。Scoreboard に不要なプレイを送っても害はありません。
- 「Always」では、送信条件を満たすプレイをすべて送ります。

コースは EX-SCORE 以外の指標も順位に使い、送信回数も少ないため、この設定による絞り込みの対象外です。`scoreboard-submit-rule.ts` の `shouldSubmitPlay` が、`scoreboard-outbox.ts` の記録をもとに送信の要否を決め、送った結果の表示は Scoreboard が決めます。送信を見送った場合はステータス行に表示します。

リザルト画面を開くと、ブラウザーは譜面からフィンガープリントのドキュメントを組み立て直し、リプレイと照合します。サーバーから求められた場合は譜面ドキュメントを添えて再送します。順位はステータス行に表示します。[Scoreboard 仕様](./scoreboard.ja.md)

プレイとコースは、送る前に IndexedDB（`be-music-scoreboard-outbox`、`scoreboard-outbox.ts`）に書き込みます。Scoreboard が受け付けるか、受け付けられないと答えたら消します。通信に失敗したとき、セッションが切れていたとき、Scoreboard が `429` か `5xx` を返したときは残しておき、ステータス行にそのことを表示します。

拒否されてすぐに消すのは、プレイそのものが対象外だと分かる場合だけです（`REFUSED_FOR_GOOD`）。オートプレイ、2 人プレイ、フィンガープリントのないプレイ、コースとして成立していないコースリプレイ、別のアカウントが送信済みのプレイ、大きすぎるプレイが当たります。ほかの理由による拒否は、どちらかのバージョンが原因かもしれません。デプロイの途中など、ページが Scoreboard より古いことも新しいこともあるためです。このようなプレイは、最初に拒否されてから 30 日間残します。1 時間後から、間隔を最長 1 日まで延ばしながら、ほかの未送信のプレイを送る機会に合わせて送り直します。その間もほかのプレイは待たせず、**Submit when** で比べる記録にも含めません。30 日を過ぎたらもう一度だけ送り、それでも拒否されたら消して、理由をステータス行に表示します。

残っているプレイは、古いものから順に送ります。

- 送るのは、ブラウザーがオンラインに戻ったとき、プレイが終わったとき、ログインした状態でページを開いたときです。送れなかったときは 1 分後にも試し、間隔を 16 分まで倍に延ばします。
- プレイ中は送りません。**Submit to Scoreboard** がオフの間も送りません。
- タブを複数開いていても、送るのは一度だけです。送るタブがプレイごとに Web Lock を取ります。応答を受け取れなかったプレイは送り直しますが、Scoreboard は同じプレイだと判別します。
- 送り先は、そのプレイをしたアカウントだけです。オフラインで開いたページは誰のものか確認できないので、そのプレイはオンラインに戻ったときにログインしているアカウントに送ります。

デプロイ先の Worker は `/api/*` を Service Binding 経由で Scoreboard の Worker に転送します。プレイヤーの設定とライブラリの設定だけは、自分で応答します。`pnpm player:web` を使う場合は、`pnpm --filter @be-music/app-scoreboard run dev` で起動したローカルの Scoreboard か、`SCOREBOARD_DEV_ORIGIN` で指定した先にプロキシします。

ゲストアカウントを引き継ぐには Options → Scoreboard の「このアカウントを保存」を選び、パスキーを登録するか Google または Discord を連携します。引き継いだプレイはアカウントのユーザー名で一覧に表示されます。パスキー・Google・Discord で別のアカウントにログインすると、ゲストのプレイがそのアカウントに移ります。このブラウザーで送信を待っているプレイも含みます。ゲストのお気に入り、ライブラリの一覧、最近のプレイは、アカウントのものに追加します。オプションはアカウントのものを残し、アカウントにないときだけゲストのものを使います（[ADR 0066](./adr/0066-library-owner.ja.md#アカウントに統合されたゲスト)）。

### BGA 動画の transcode

ブラウザが BGA 動画をデコードできないとき、`loadVideoTexture` はそれを H.264 に transcode し、ネイティブの動画と同じ `<video>` / Pixi `VideoSource` の経路で再生します。ホストが Worker を登録し（`./compute` の `configureBGAVideoWorkers`。各エントリーは `runBGAVideoDecodeWorker()` / `runBGAVideoEncodeWorker()` を呼ぶ）、ブラウザに Media Source Extensions があれば、transcode は逐次的に進みます。動画は fragmented MP4 を `MediaSource`（iPhone のように `ManagedMediaSource` があればそちら）経由で届いた順に再生するため、BGA は最初のフレームができた時点で使えます。

```mermaid
flowchart LR
  subgraph decode["デコード Worker"]
    ffmpeg["ffmpeg.wasm"] --> device["出力デバイス"]
  end
  subgraph encode["エンコード Worker"]
    webcodecs["WebCodecs H.264"] --> mux["Mediabunny fMP4"]
  end
  device -- "y4m フレーム" --> webcodecs
  device -- "libx264 fMP4" --> main
  mux -- "fMP4" --> main["メインスレッド<br/>MediaSource"]
  main --> video["video 要素"]
```

- デコード Worker は無改造の ffmpeg.wasm コアを起動し、ffmpeg の出力先としてキャラクターデバイスを登録します。これで `exec` の実行中に出力が少しずつ JavaScript に届きます。出力は偶数の寸法に縮小し、最大 60 fps の固定フレームレートに揃えるため、可変フレームレートの素材も時刻がずれません。
- cross-origin isolated なページでは、ffmpeg が y4m の生フレームを書き、エンコード Worker が WebCodecs（ハードウェア優先）で符号化して Mediabunny で多重化します。デコーダはエンコーダより数フレーム以上先行すると `SharedArrayBuffer` のカウンターで待つ（`Atomics.wait`）ため、フレームを捨てることも生フレームが溜まることもありません。
- それ以外のページ（`Cross-Origin-Embedder-Policy: credentialless` に対応しない Safari など、ページを isolated にできないブラウザー）、「Use WebCodecs encoder」がオフのとき、WebCodecs のエンコーダが失敗したときは、ffmpeg 自身の libx264 で直接 fragmented MP4 を書きます。デコードと同じスレッドで符号化するので、デコードの速さは自然に抑えられます。
- media source は stream が終わるまで仮の長さを宣言するため、まだ transcode されていない位置へシークした cue はそこでフレームを待ちます。複数のトラックで同じバイト列を使う動画は 1 つの transcode を共有し、transcode は同時に 2 本まで走り、それを使う最後の動画を閉じると取り消します。
- LR2 スキンの動画も同じ経路を通ります。決定画面は数秒で終わり、選曲画面の動画を待てないため、決定画面の動画は選曲画面を表示している間に 3 本目の枠で transcode しておきます（`prepareLR2DecideVideos`）。
- Worker か MSE がないとき、または最初のフレームより前に stream が失敗したときは、従来どおりファイル全体を transcode してから再生します。
- **Transcode quality**（Options → Advanced → BGA video transcode。低、標準（既定）、高、最高）で、どの経路で変換するときの画質も決めます。libx264 の `-crf`（34、30、25、21。`resolveBGATranscodeCRF`）と、WebCodecs のエンコーダーのビットレート（1 ピクセル・1 フレームあたり 0.05、0.08、0.15、0.25 ビット、最低 500 kb/s。`estimateBGATranscodeBitrate`）です。次に読み込む譜面から反映し、別の画質で変換済みのストリームは使い回しません。

### BGA カメラ

Options → **Camera** で、プレイ画面の BGA の枠に、譜面の BGA の代わりにカメラの映像を映せます。ウェブカメラで手元を写して打鍵の様子を見せたり、配信で顔を出したりするときに使います。内蔵スキン（Synesthesia・Plain・Native）、LR2 スキン、beatoraja スキンのどれでも使えます。

```mermaid
stateDiagram-v2
    [*] --> off
    off --> standby: オンにする
    standby --> starting: プレイを表示
    starting --> live: getUserMedia
    starting --> denied: 拒否
    starting --> missing: 未接続
    live --> standby: プレイを離れる
    live --> missing: 抜線 / トラック終了
    missing --> starting: 再接続
    live --> off: オフにする
```

- **共通の入口。** アプリの `BGACameraService`（`services/bga-camera.ts`）が `getUserMedia` でカメラを開き、`MediaStream` を `PlayScene.setBGACamera({ stream, mirror })` でプレイに渡します。シーンはそれを `BGACameraFeed`（`media/bga-camera.ts`。譜面の動画 BGA と同じく、ミュートした `<video>` と Pixi の `VideoSource`）に包み、プレイセッションの `bgaCamera` に置きます。`renderBGA`（内蔵と LR2 のプレイ画面）と beatoraja の BGA 層は、譜面の BGA の代わりにその texture をすべての BGA の矩形に、黒地に全体が収まるように描き（`fitBGACameraRect`）、譜面の動画は止めます。BGA を自分で合成する Be-Music Skin（`drawsBGA`。Native スキン）には、256x256 の canvas を `frame.bga.base` として渡します。BGA の設定や譜面に BGA があるかどうかにかかわらず映し、内蔵スキンはそのために BGA の枠を描きます。左右反転は texture を反転する（`groupD8.MIRROR_HORIZONTAL`）ので、sprite は変えません。
- **カメラが動くとき。** 設定がオンで、プレイがステージにあるときだけです。シーンルーターの `setScene` が表示中のシーンをサービスに伝えるので、選曲・決定・リザルト画面ではカメラを止めます。リトライでは開いているカメラをそのまま引き継ぎます。オン / オフ、カメラ、左右反転の変更は、プレイ中でも次のフレームから反映されます。
- **カメラの選択。** 一覧は `enumerateDevices` から作り、`devicechange` で更新します。一度カメラを許可するまで、ブラウザはカメラの名前を教えないので、フォルダに **Allow camera access** ボタンを置き、一度だけ許可を求めてすぐカメラを止めます。名前が分かったあとは無効になります。選んだカメラは `deviceId` と名前の両方で覚えるので、ブラウザが id を変えても見つけ直せます（`bga-camera-settings.ts` の `pickCamera`）。
- **カメラを失ったとき。** プレイ中にカメラが抜かれたり、許可が取り消されたりするとトラックが終わります。サービスはカメラを閉じ、プレイは次のフレームから譜面の BGA に戻り、ステータス行で知らせます。選んだカメラがつながっていなければ待ち、つながったときに開きます。
- **プレビュー。** **Show camera in BGA** がオンで Camera タブを表示している間、選んだカメラをタブの中に、プレイと同じ向き（左右反転を含む）で映します。ボタンを押す必要はなく、プレイの前に画角を合わせられます。プレイ中ならその映像を共有し、設定をオフにする、タブを離れる、ダイアログを閉じる（プレビューが表示されなくなる）、カメラがなくなる、のいずれかで止めます。
- **解像度と縦横比。** **Camera resolution**（カメラのまま、480p、720p、1080p）と **Camera aspect ratio**（カメラのまま、4:3、16:9、1:1）は、カメラに `ideal` の制約として求めます（`cameraConstraints`）。対応しないカメラは近い値で開きます。変えるとその値でカメラを開き直します。
- **プライバシー。** 映像はプレイの canvas にしか行かず、どこにも送りません。Capture の録画は canvas を記録するので、BGA の枠ごとカメラの映像も記録されます。
- **cross-origin isolation。** `MediaStream` は cross-origin のリソースではないので、COEP `credentialless` の影響を受けません。cross-origin isolated の状態で、Chromium の偽カメラ（`--use-fake-device-for-media-stream`）を使って確かめました。
- **リプレイとゴースト。** リプレイも同じプレイシーンで再生するので、カメラを映せます。ゴーストのプレイフィールドやペースメーカーは自分の BGA を描かないので、影響しません。

### オーディオサービス

`createAudioService()`（`@be-music/player-browser/audio`）は、プレイ中の譜面の音以外を鳴らす唯一の手段です（[ADR 0007](./adr/0007-one-system-audio-context.ja.md)）。scene session はできるごとにこれで音を鳴らします。どの選曲画面、決定画面、プレイ画面、リザルト画面もこれで鳴らします（プレイは `openPlayGraph` で専用のグラフを開きます）。Web プレイヤーは起動時にサービスを 1 つ作り、これで作るすべての scene に渡します。beatoraja のテーマを読み込むと、beatoraja の選曲画面のパスで指す効果音と選曲 BGM、beatoraja の選曲画面・決定画面・プレイ画面・リザルト画面のスキンの音のために、そのファイルを設定します（`setTheme({ files })`）。

```mermaid
flowchart LR
  subgraph system["システム用、共有"]
    bgm[BGM] --> duck[プレビュー中は消音]
    duck --> music[音楽バス]
    jingle[ジングル] --> music
    preview[譜面のプレビュー] --> music
    music --> analyzer[解析]
    cue[効果音・スキンの音] --> cues[効果音バス]
  end
  subgraph play["プレイ用、プレイごと"]
    samples[譜面のサンプル] --> bus[オーディオバス]
  end
  music --> master[マスター音量]
  cues --> master
  bus --> master
```

- システム用の AudioContext は最初に使うときに作ります。ユーザー操作の前のページで、ブラウザーが開始を拒む AudioContext を作らないためです。音はバイト列（またはテーマのファイル）ごとに 1 回だけデコードし、デコードの失敗も覚えておきます。
- `setTheme({ sounds, files })` でテーマの `SystemSoundSet`（player-scene-model）と、beatoraja のテーマならそのファイルを設定します。`playCue(slot)` はその効果音を 1 回鳴らします。`playBGM` と `playJingle` はスロットか解決済みの `SystemSound` を受け取ります。パスで指定された音（beatoraja テーマの効果音など）はテーマのファイルから読みます。
- `playBGM(sound, { owner, volume, loop, duckUnderPreview })` が鳴らす BGM は常に 1 つです。別の BGM なら置き換え、同じ BGM ならそのまま鳴らし続けてオーナーと音量だけを変えます。譜面のプレビューが鳴っている間は消音します。`duckUnderPreview` が `false` なら消音しません。
- `skinSounds.play` / `loop` / `stop` は beatoraja スキンの `main_state.audio_*` です。`skinSounds.owned(owner)` は同じ呼び出しをオーナー付きで行います。
- `preview.focus(target, owner)` は 1 つの `ChartPreviewEngine` を動かします。`analyzer.sample(now)` は、音に反応する Be-Music Skin のために音楽バスを解析します。
- `openPlayGraph(chart, mode, busOptions, { owner, outputBuffer, isPaused })` は、プレイ専用の AudioContext（`interactive`。`outputBuffer: 'small'` ならいちばん小さいバッファ） と、`#VOLWAV` を反映したオーディオバスを開き、バスの出力に解析を付けます。`close({ delayMs, beforeClose })` で、余韻を鳴らしきってから閉じます。プレイはこの AudioContext の時計に従うので、グラフはこれを動かし続けます。ブラウザーが開始を拒んだときや、あとから止めたとき（電話、ほかのアプリ、出力デバイスの変更）は、すぐに再開します。それができなければ、ページが前面に戻ったときか、プレイヤーが次にキー、タッチ、クリックの操作をしたときに再開します。`isPaused` はプレイが一時停止中かどうかを返し、一時停止中の AudioContext には手を出しません。
- `chartSamples` は、直前のプレイのデコード済みサンプルを持ちます。クイックリトライ（F5、リザルトでの R）や、同じ楽曲の別の譜面のプレイ（NORMAL → HYPER）で、サンプルをデコードし直しません（[#953](https://github.com/nulltask/be-music/issues/953)）。デコード結果は、`#WAV` のパスが（譜面のフォルダー、`#PATH_WAV`、コーデックの代替を経て）解決される音声ファイルごとに、オブジェクトの同一性で持ちます。2 つの譜面がデコード結果を共有するのは、パスがまったく同じファイルに解決されるときだけです。別のフォルダーにある同名のファイルや、別の `#PATH_WAV` ではデコードし直します。`chart/play-audio.ts` は、プレイが鳴らしうるすべてのファイルを渡してこれを確保します。それらのファイルのデコード結果は残り、それ以外はプレイがデコードする前に手放すので、キャッシュが持つのは多くても 1 プレイ分で、別の `#RANDOM` 分岐で増えることはありません。別のソース（ドロップしたフォルダーやアーカイブ。同一のオブジェクトか）や別のコンテキストのサンプルレートのプレイは、先にすべてを手放します。キャッシュが持つのはデコードしたままのものだけです。プレイごとに RANDOM を引き直し、ピッチを保つ伸縮、`#WAVCMD` / `#EXWAV` は新しいバッファーに施し、新しいリプレイを記録します。サンプルは、選曲画面のカーソルが同じ楽曲（同じソースとフォルダー）の譜面にある間は残ります。プレビューがそれ以外の譜面に合うか、どの譜面にも合わなくなると手放します（`chartSamples.keepTrackOf`）。PRACTICE の小節選択ダイアログも、その譜面のプレイと同じようにこれを確保します。そのため、小節の試聴は直前のプレイのデコード結果を使い、続くプレイ（Start practice）は試聴でデコードした結果を使うので、同じファイルを 2 度デコードしません。Web プレイヤーは `pagehide` で `chartSamples.release()` を呼びます。SILENT のプレイと `dispose()` も手放します。

  ```mermaid
  stateDiagram-v2
    state "空" as Empty
    state "保持" as Holding
    [*] --> Empty
    Empty --> Holding: 譜面のプレイ
    Holding --> Holding: 同じ譜面のリトライ
    Holding --> Holding: 別の譜面（先に手放す）
    Holding --> Empty: 選曲画面、pagehide、SILENT、dispose
  ```

- `stopOwned(owner)` は、そのオーナーが鳴らしたものをすべて止めます。BGM、ジングル、効果音、スキンの音、そのオーナーがフォーカスしたプレビュー、まだ閉じ始めていないプレイのグラフです。AudioContext を閉じても音は止まらなくなったので、scene は画面を出るときにこれを呼びます。オーナーなしで鳴らした音は最後まで鳴ります（選曲画面を出るときの決定音など）。`dispose()` はすべてを止め、すべての AudioContext を閉じます。
