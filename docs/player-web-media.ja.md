[English version](./player-web-media.md)

# ブラウザープレイヤーの音声・BGA・録画

[ブラウザープレイヤーの概要](./player-web.ja.md)

<details>
<summary>目次</summary>

- [Audio, BGA, recording](#audio-bga-recording)
  - [音声出力](#音声出力)
  - [音量の正規化](#音量の正規化)
  - [BGA の描画](#bga-の描画)
  - [録画とリザルト](#録画とリザルト)
  - [Leaderboard への送信](#leaderboard-への送信)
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
- beatoraja theme audio は Lua `main_state.audio_play` / `audio_loop` call、select BGM、navigation system sound、decide BGM、result jingle に同じ browser bundle lookup を使います。

### 音量の正規化

**Options → Audio → Loudness normalization (next play)**（`PlaySessionOptions.loudnessNormalization`、既定はオフ）は、譜面ごとに 1 つの固定ゲインで鳴らし、マスタリングの音量が異なる譜面どうしの聴感上の音量をそろえます。ReplayGain 2.0 にならい、譜面の AUTO プレイのミックスが −18 LUFS になるゲインを使います。これは Be-Music 独自の機能で、方針も Be-Music が決めたものです。プレイ中のサンプルが解析の想定どおりの時刻に鳴るとは限らないため、ミックスのトゥルーピークを −3 dBTP 以下に抑えます。上げ幅は最大 +12 dB です。

```mermaid
flowchart TD
    A[サンプルのデコード完了] --> B{正規化 ON?}
    B -- いいえ --> U[ゲイン 1]
    B -- はい --> C[AUTO プレイのミックスを計画]
    C --> D{保存済みの測定値?}
    D -- あり --> G[ゲインを計算]
    D -- なし --> E[区間ごとにオフラインでレンダリング]
    E --> F[区間ごとにワーカーで測定]
    F -- 測定成功 --> K[測定値を保存] --> G
    F -- 無音 --> U
    E -- 失敗 --> U
    G --> S[譜面の開始前に設定]
    U --> S
```

- **Loudness offset (dB)**（`PlaySessionOptions.loudnessOffsetDb`、−12〜+12、既定は 0）は目標を動かします。+6 なら −12 LUFS を目指します。多くの譜面は −18 LUFS より大きく作られているので、正規化すると普通は音量が下がります。この補正で大きめに鳴らせます。ピーク上限と上げ幅の上限は変わらないので、音の大きい譜面は補正の分まで上がらないことがあります。補正は測定にもそのキーにも含まないので、値を変えても測り直しません。
- 解析用のミックスは、プレイと同じ音声経路で作ります。`runtime/loudness-render.ts` が、譜面のサンプルトリガー（BGM と全レーンのキー音。不可視ノーツは除き、LR2 のテンポ反転以降は鳴らさない）と `#xxx97` / `#xxx98` の音量変化を、プレイのテンポで並べます。それを `WebAudioSession` が、プレイと同じように組んだ音声バス（コンプレッサーのモード・段・パラメーター、バスの音量）に流します。どちらもステレオの `OfflineAudioContext` 上で動きます。サンプルレートは、ミックスのサンプルの多くがデコードされたレート、つまりプレイの `AudioContext` のレートです（デコードされたサンプルがなければ 48 kHz）。そのためサンプルをリサンプリングしません。ルーティング、`#WAVCMD` / `#EXWAV` のゲイン、同じスロットの再発音、bmson のスライス、LRX のボイスはプレイと同じです。ミックスは最後のサンプルが鳴り終わるところまでです。描画では、各音を鳴る約 2 秒前に予約し、1 秒ごとに描画を止めて次の音を予約します。プレイのエンジンがオーディオクロックの少し先だけを予約するのと同じです。最初にまとめて予約した音は、鳴るまで毎回の処理単位（quantum）で描画の負担になるため、譜面全体を一度に予約すると長い譜面ほど描画が大幅に遅くなっていました。40 秒以上のミックスは、区間に分けて並行して描画します。区間ごとに `OfflineAudioContext` を作るので、ブラウザーはそれぞれを別のスレッドで描画します。区間の数は最大 4 で、端末のコア数より 1 つ少なく、各区間が受け持つ長さは 20 秒以上で、測定の 100 ms ブロックの境目から始まります。各区間は受け持つ部分の 2 秒前から描画を始め、そこでまだ鳴っている音は、プレイがその位置にシークしたときと同じように途中から鳴らします。受け持つ部分に入るころにはコンプレッサーが落ち着いています。描画はマスターゲイン 1、つまり `#VOLWAV` を掛ける前の信号で行います。この段は全コンプレッサーの後にあり、信号を定数倍するだけなので、測ったラウドネスとトゥルーピークに `#VOLWAV` の dB を足して（`offsetLoudnessMeasurement`）ゲインを求めます。そのため、1 回の測定で、どの `#VOLWAV` の譜面にも使えます。
- ミックスは Be-Music 自身が ITU-R BS.1770 に沿って測ります（`runtime/loudness-meter.ts`）。統合ラウドネスは、K 特性フィルター（BS.1770 のフィルターを、libebur128 と同じ式でミックスのレートに合わせて求める）、100 ms ごとの 400 ms ブロック、−70 LUFS の絶対ゲートと 10 LU 下の相対ゲートで求めます。トゥルーピークは BS.1770 付録 2 の 4 倍ポリフェーズ補間フィルターで求めます。各区間は描画が終わるとすぐ、共有ワーカープール（[ADR 0010](./adr/0010-browser-task-pool.ja.md)）で、まだ描画中の区間と並行して測ります。区間ごとの 100 ms ブロックのパワーとピークを合わせて、ミックス全体の結果にします。トゥルーピークは、これまでに見つかったピークを補間で超えようがない静かな箇所を飛ばすので、全サンプルを読んだ場合と同じ値になります。この測定器が BS.1770-5 の全要件を満たすかは検証していないため、完全準拠はうたいません。以前ミックスを測っていた ffmpeg の `ebur128`（[ADR 0045](./adr/0045-own-loudness-meter.ja.md)）と比べると、統合ラウドネスは、正弦波、ノイズ、長い無音区間、低音の多い信号、ハイハット、サンプル間ピークの信号と実際の譜面で、差が 0.04 LU 以内でした。トゥルーピークは、実際の譜面では差が 0.1 dB 以内で、合成した信号では `ebur128` より 0.3〜0.8 dB 低く出ました。これは `ebur128` のリサンプラーが行き過ぎるためで、山がサンプルの間にある −0.45 dBFS の正弦波は、`ebur128` では +0.2 dBTP、この測定器では −0.27 dBTP でした。2 分の譜面の解析は 1.8 秒から 0.65 秒になりました。400 ms より短いミックス、無音のミックス、32 ビットのステレオ PCM で 96 MiB（48 kHz で約 4 分 22 秒）を超えるミックスは測定せず、ゲイン 1 で鳴らします。デコードできなかったサンプルはプレイでも鳴らないので、そのサンプルを除いたミックスを測ります。ファイルが恒久的に欠けている譜面も正規化されます。キャッシュキーにはそのサンプルを「欠け」として記録するので、あとでファイルがデコードできるようになれば測り直します。
- 測定値は、解析器とミックスのバージョン、ミックスを描画したレート、ミックスの音と設定（`#VOLWAV` は含まない）、鳴らす各サンプルのデコード済み PCM から求めた SHA-256 をキーに保存します。そのため、同じ名前でもファイルが変われば測り直します。Web プレイヤーは IndexedDB（`be-music-loudness`、`configureLoudnessMeasurementStore` 経由）に保存します。保存するのは測定値だけで、目標値、ピーク上限、上げ幅の上限、マスター音量はキーに含めません。失敗した測定は保存せず、同じミックスは 5 分間測り直しません。
- 譜面は解析を最大 15 秒待ちます。その間、プレイは NOW LOADING のままで、読み込みの進捗に解析の進み具合が入ります。音声のデコードが終わったあとの残りを、BGA の読み込みと解析が半分ずつ受け持ちます。解析の分は、各区間のレンダリング（1 秒ごとの停止のたび）と測定に合わせて進みます。保存済みの測定値があれば、その半分はすぐに埋まります。ホストは `PlayScene.skipLoudnessAnalysis` で待ちを打ち切れますが、Web プレイヤーにそのボタンはありません。待ちが上限に達したとき、スキップしたとき、何かが失敗したときは、ゲイン 1 で鳴らします。進行中の測定は最後まで走り、次のプレイのために保存します。
- ゲインは、バスの master-gain 段（全コンプレッサーの後、録音タップの前）で `#VOLWAV` に掛け合わせます。録音には正規化後のミックスが入ります。ゲインは譜面の開始前に一度だけ設定し、プレイ中は変わりません。システム音、選曲画面の BGM、試聴の音量は変わりません。NONSTOP コース、小節を選んだ PRACTICE、LR2 の SILENT は、解析がミックスを再現できないため解析しません。
- Bemuse サーバーの曲の ReplayGain（Options の「Bemuse ReplayGain」）は `#VOLWAV` に掛け合わせて反映するので、正規化がそれより優先されます。ピーク上限や上げ幅の上限に引っかからない限り、Bemuse ReplayGain のオン・オフにかかわらず曲は −18 LUFS で鳴り、切り替えても測り直しは起きません。Bemuse 本来の式は ReplayGain にさらに 4 dB 足すので、正規化をオンにすると、Bemuse で聴くよりその程度小さく聞こえることがあります（どれだけ小さくなるかは、サーバーの ReplayGain がどの基準レベルで計算されたかによりますが、Be-Music はそれを知りません）。
- ブラウザーのコンソールには、各段階を `loudness` スコープの info レベル（既定で表示される）で出します。解析しない理由、計画（音の数、ミックスの長さ、欠けたサンプル、`#VOLWAV` の dB）、キャッシュのヒットとミス、測定とその所要時間、測定値を保存できたか、確定したゲインとその内訳（測ったラウドネスとトゥルーピーク、目標が求めるゲイン、ピーク上限が許す最大値、どの上限が効いたか、またはゲイン 1 になった理由）です。最後に、譜面の開始時に適用したゲインを出します。

### BGA の描画

- BGA は chart BGA event が参照する still image と video asset を扱います。
- BGA rect（LR2 の `#DST_BGA`、beatoraja の `bga`、built-in frame）はいずれも 256x256 の BMS キャンバスとして扱います。長辺 256 px 以下の静止画は等倍のまま X 軸中央・上詰めで黒地の上に置き、それより大きい画像と動画は rect いっぱいに描きます（[フォーマット互換性](./format-compat-bms.ja.md#217-bga)）。
- default family は LR2 skin と同じ chart BGA layer stack を built-in BGA frame 内に描画します。
- BMS rendering は `#BGAxx` の部分領域、EXBMP 静止画・不透明動画の透過色、面ごとの A1〜A4 ARGB、キー入力連動 A5 SWBGA を反映します。SWBGA は透過色付き動画の切り出しと NONSTOP のリソース変換にも対応します。選択と表示はステージ境界で終了し、アニメーションと動画の時計は FIT に合わせます。[BMS 対応範囲](bms-spec.ja.md)を参照してください。
- bmson の BGA は `bga.bga_events`、`bga.layer_events`、`bga.poor_events` を使います。BMS のレイヤーでは黒いピクセルを透明にし、bmson のレイヤーではそのまま描画します。
- ブラウザが再生できない BGA 動画（`.wmv`、`.avi`、`.mpg` など）は、ffmpeg.wasm と single-threaded の `@ffmpeg/core` で H.264 に transcode し、transcode の途中から再生を始めます（[BGA 動画の transcode](#bga-動画の-transcode)）。現在の 0.12.x の multithreaded core は libx264 でクラッシュするため含めていません。BGA 動画の音声はいずれにしても扱いません。

### 録画とリザルト

- 譜面が最後まで進むと、少し待ってからリザルト画面を開きます。すでに鳴っている音は画面が切り替わった後も続きます。
- **毎回プレイを録画** をオンにすると、プレイごとに MP4 または WebM を自動でダウンロードします。**録画のリザルト表示時間（秒）** で、演出後からフェードアウトの終わりまでの時間を指定します。既定は 3 秒です。0 秒にすると、演出が終わった時点で録画を終了します。保存が終わるまで画面にはリザルトが残ります。Native スキンで録画するときは、プレイ画面とリザルト画面に Synesthesia が適用されます。
- リプレイの記録・ダウンロード・再生は [リプレイ仕様](./replay.ja.md) を参照してください。

### Leaderboard への送信

手動プレイの結果を送るには、Options の Leaderboard で「Submit to Leaderboard」をオンにします。既定ではオフです。リプレイの自動保存と同じく、プレイ開始時の設定が適用されます。送信にはログインが必要で、ゲストアカウントも使えます。

送信するプレイは「Submit when」で選びます。この設定もプレイ開始時に確定します。

- 「EX-SCORE improves (first play always)」が既定です。開始時に、その譜面と判定ルールの自己ベストを `be-music.chart-best-records` から読みます。EX-SCORE の記録がない初回と、自己ベストを上回ったプレイを送ります。
- 「Always」では、送信条件を満たすプレイをすべて送ります。

コースは EX-SCORE 以外の指標も順位に使い、送信回数も少ないため、この設定による絞り込みの対象外です。`leaderboard-submit-rule.ts` の `shouldSubmitPlay` が送信の要否を決め、送った結果の表示は Leaderboard が決めます。送信を見送った場合はステータス行に表示します。

リザルト画面を開くと、ブラウザーは譜面からフィンガープリントのドキュメントを組み立て直し、リプレイと照合します。サーバーから求められた場合は譜面ドキュメントを添えて再送します。順位はステータス行に表示します。[Leaderboard 仕様](./leaderboard.ja.md)

デプロイ先の Worker は `/api/*` と `/leaderboard/*` を Service Binding 経由で Leaderboard の Worker に転送します。`pnpm player:web` を使う場合は、`pnpm --filter @be-music/app-leaderboard run dev` で起動したローカルの Leaderboard か、`LEADERBOARD_DEV_ORIGIN` で指定した先にプロキシします。

ゲストアカウントを引き継ぐには Options → Leaderboard の「このアカウントを保存」を選び、パスキーを登録するか Google または Discord を連携します。引き継いだプレイはアカウントのユーザー名で一覧に表示されます。パスキー・Google・Discord で別のアカウントにログインすると、このブラウザーのゲストプレイがそのアカウントに移ります。

### BGA 動画の transcode

ブラウザが BGA 動画をデコードできないとき、`loadVideoTextureFromBytes` はそれを H.264 に transcode し、ネイティブの動画と同じ `<video>` / Pixi `VideoSource` の経路で再生します。ホストが Worker を登録し（`./compute` の `configureBGAVideoWorkers`。各エントリーは `runBGAVideoDecodeWorker()` / `runBGAVideoEncodeWorker()` を呼ぶ）、ブラウザに Media Source Extensions があれば、transcode は逐次的に進みます。動画は fragmented MP4 を `MediaSource`（iPhone のように `ManagedMediaSource` があればそちら）経由で届いた順に再生するため、BGA は最初のフレームができた時点で使えます。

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
- `openPlayGraph(chart, mode, busOptions, { owner })` は、プレイ専用の `interactive` な AudioContext と、`#VOLWAV` を反映したオーディオバスを開き、バスの出力に解析を付けます。`close({ delayMs, beforeClose })` で、余韻を鳴らしきってから閉じます。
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
