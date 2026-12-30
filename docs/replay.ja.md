[English version](./replay.md)

# リプレイ（プレイ履歴）仕様

Be-Music のリプレイには、プレイ時の譜面、入力、適用した設定が入ります。シミュレーターはこの記録から結果を再現し、別のルールセットでも再判定できます。

<details>
<summary>目次</summary>

- [関連ページ](#関連ページ)
- [設計原則: 「結果ログ」ではなく「入力リプレイ」](#設計原則-結果ログではなく入力リプレイ)
  - [入力ソース](#入力ソース)
  - [判定ランクと TOTAL](#判定ランクと-total)
  - [プレイのルール](#プレイのルール)
  - [プレイの終わり方](#プレイの終わり方)
  - [プレイオプション](#プレイオプション)
- [記録](#記録)
  - [解放のない入力](#解放のない入力)
- [互換ルールセット](#互換ルールセット)
- [LR2 / beatoraja / DX Mode リザルトの再現](#lr2--beatoraja--dx-mode-リザルトの再現)
  - [ほかのルールセットでの再判定](#ほかのルールセットでの再判定)
  - [再現度に関する注意](#再現度に関する注意)
- [コースのリプレイ](#コースのリプレイ)
  - [コースのリプレイを再生する](#コースのリプレイを再生する)
- [CLI](#cli)
- [バージョニング](#バージョニング)
- [譜面の実効表示オプション](#譜面の実効表示オプション)
- [bmson TOTAL 0 の任意設定](#bmson-total-0-の任意設定)

</details>

## 関連ページ

- [ブラウザーのリプレイ再生・履歴・ゴースト](./replay-browser.ja.md)
  - <a name="リプレイ再生"></a>[リプレイ再生](./replay-browser.ja.md#リプレイ再生)
  - <a name="リプレイスロット"></a>[リプレイスロット](./replay-browser.ja.md#リプレイスロット)
  - <a name="ゴースト"></a>[ゴースト](./replay-browser.ja.md#ゴースト)
  - <a name="プレイヤーが見ていたもの"></a>[プレイヤーが見ていたもの](./replay-browser.ja.md#プレイヤーが見ていたもの)

## 設計原則: 「結果ログ」ではなく「入力リプレイ」

リプレイには、判定を計算し直すためのデータを記録します。元になるデータは次の 3 つです。

1. **`chart`** — 実際に画面を流れた解決済み譜面。`#RANDOM` 制御構文の解決後、レーンシャッフル
   （RANDOM / MIRROR / S-RANDOM）と DP FLIP の適用後の最終配置です。ロングノートは `timeUs` / `endTimeUs`
   を持つ 1 オブジェクトとして保存し、地雷は解決済みのゲージダメージを持ち（KaleidBeat のポーションは `recovery` を持つ種別
   `potion` のノーツ、ロングノートの `lnMode` は KaleidBeat の HLN である `4` になることがあります）、`#TOTAL` / `#RANK` /
   `#DEFEXRANK` は、譜面に書かれた値と単位を組にして保持します（[判定ランクと TOTAL](#判定ランクと-total)。各ルールセットが自分のデフォルト式を適用できるように）。
   `chart.sha256` には譜面**ファイル**の SHA-256 を刻印し、ログを内容ベースで元譜面と照合できます。
   `chart.md5` には同じバイト列の MD5（LR2 と LR2IR が使うキー）を刻印します。
   KaleidBeat の `.bmd` 譜面には `chart.bmd: true` を付け、表示側がそのスコアを見分けられるようにします。ほかの譜面では省略します。
   2 つの Be-Music Fingerprint（`bmfp0:…`、[fingerprint-spec.ja.md](./fingerprint-spec.ja.md) を参照）は、
   ファイルのバイト列ではなく遊ぶ内容で譜面を識別するので、キー音 / BGA / メタデータの編集や
   保存し直しを経ても、同じ譜面のログどうしが一致します。BMS ↔ bmson の変換をすると一致しません。`chart.chartFingerprint` はすべての
   `#RANDOM` / `#SWITCH` の枝を含むので、どの枝を引いたかに関わらず同じ譜面のプレイはすべて同じ値を持ちます
   （譜面ごとにプレイをまとめるキーです）。`chart.playFingerprint` はこのプレイで引いた枝を表します。制御構文の
   ない譜面では 2 つは等しくなります。レーンオプション（RANDOM / MIRROR / S-RANDOM、DP FLIP）はどちらにも
   含みません（これらは `play` に記録します）。記録処理はどちらも元の譜面（`recordReplay.sourceChart`、読み込んだ
   ままの譜面。ホストが渡さなければエンジンは受け取った譜面を使います）と `play.randomDraws` から、譜面の
   パス（`recordReplay.chartPath`、なければ `PlayerOptions.laneModeExtension` の拡張子）をレーン構成の入力として
   求めます。エンジンに渡す前に `#RANDOM` を解決したりレーンを書き換えたりするホスト（ブラウザプレイヤーはすべての譜面を解決し、beatoraja シーンは DP FLIP
   を譜面に焼き込みます）は元の譜面を渡します。渡さなければ譜面 fingerprint は省かれ、プレイ fingerprint はホストの
   作業用コピーを表してしまいます。求められなかったフィールドは省きます。これらのフィールドの無いログもそのまま
   読み込めます。
   `chart.reversalTimeUs` はイベントの打ち切り時刻、`chart.reversalActivationUs` は判定と描画を反転する更新の時刻です。反転した更新でステージが自動終了したプレイは、`complete-at-reversal` で終わったと記録し、再生時も記録済みの発動時刻で終了します。反転後に離脱したプレイは `quit-after-reversal` と記録し、未判定ノートが残るとゲージを 0 にします。負の初期 BPM や小数の STOP を含む譜面では、修正後のタイミングやフィンガープリントが旧版と異なる場合があります。
2. **`inputs`** — プレイアブルレーンに届いた全ての生のキー押下・解放
   （`{ timeUs, action: 'down' | 'up', channels, source }`）。`source` は必須で、プレイの
   [入力ソースの表](#入力ソース)（`play.inputSources`）にある物理的な入力の `id` です。`source` が正本です。判定と
   シミュレータはスクラッチのホールドをこれで識別し（beatoraja のバックスピンスクラッチとスクラッチ LN の規則）、レーンの
   ホールドと ANY KEY の割り当てもこれで行います。物理的な入力が分かるときは `code`（キーボードの `KeyboardEvent.code`。
   `'KeyZ'` や `'ShiftLeft'` など。タッチレーンは `'touch'`。診断用）を持ち、入力が解放を伝えないため（kitty キーボード
   プロトコルのない端末）エンジンが推定した `up` には `inferred: true` が付きます。これはエンジンがキーを離したとみなした
   瞬間です。`inferred` は診断用で、リプレイとシミュレータは他の `up` と同じに読みます。スクラッチの押下には、表示用に
   ターンテーブルを回した向き `spin: 'cw' | 'ccw'` が付くことがあります（リプレイのターンテーブルのアニメーション）。判定は
   `source` を読みます（[`player-spec.ja.md`](./player-judgment.ja.md#入力ソース) を参照）。
   入力は判定へ変換せず、ノートへの割り当ても
   行わず、空 POOR の原因になる「ノートに対応しない入力」もすべて残します。入力は時刻順に読みます。同じ
   マイクロ秒の入力は、一覧に並んだ順、つまりエンジンが受け取った順に読みます。
3. **`play`** — スコアに影響する設定。モード（manual / auto）、サイドごとのオートスクラッチ（`autoScratch`）、選択ゲージ
   （`gauge`）、最終配置を生んだレーンオプション（`randomLane`、`dpFlip`）、判定に使ったルール
   （[`rules`](#プレイのルール)）、デバッグ用判定幅オーバーライド、プレイの終わり方（[`end`](#プレイの終わり方)）、
   `endOnFailure`（サバイバル系ゲージが尽きた時点でプレイを終えたこと）、`tempo`（プレイテンポ
   `PlayerOptions.speed`。1 以外のときだけ記録。譜面・音・クロックが `tempo` 倍の速さで進みます。判定と入力時刻は
   譜面時刻のままなので再シミュレーションには影響せず、リプレイはこのテンポで再生します。省略時 1。リプレイ
   （`replayInputs`）から記録し直したログにも付きません。その速さは再生の速さにすぎないためです。この練習用
   プレイはランキング対象外。これは開始時のテンポで、プレイ中の変更は `tempoChanges` に `{ timeUs, tempo }` として
   並びます。1 以外への変更が 1 つでもあれば練習用プレイです。ホストは入力コマンド `{ kind: 'tempo' }` でテンポを
   変え、エンジンが適用した譜面時刻で記録されます。リプレイはホストが変更を `PlayerOptions.replayTempoChanges` で
   渡すとそれに従います）、`view` と `viewChanges`（プレイヤーが見ていたもの。
   ハイスピード、ハイスピード固定、表示時間 ms、各サイドのレーンカバーをレーンの高さに対する割合で表した
   `sudden`・`hidden`・`lift` の開始時の値と、プレイ中の変更を譜面時刻で並べたもの。ホストは変更を
   `{ kind: 'view' }` の入力コマンドで送ります。判定はこれに依存せず、リプレイとゴーストは見る人が選んだ範囲を
   再現します。`ReplayPlaybackOptions`）、コースのステージなら `course`
   （コースの種類、ゲージ表と判定の制約、前のステージが残したゲージ値・コースのコンボ・コースの最大コンボを表す
   `carryIn`）、`randomDraws` です。`randomDraws` はこのプレイの `#RANDOM` /
   `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` の結果を `RandomDraws`（`@be-music/chart-model`）として表したもので、
   譜面のそうした行ごとにファイル順で `{ command, range, value }` を 1 つ持ちます。これはエンジンが遊んだ
   `PlayerOptions.randomDraws` です。どのホストもプレイごとに 1 回だけ引き（`@be-music/player-engine` の
   `resolvePlayChart`）、同じ draws をエンジンに渡し、エンジンがそれを記録します。譜面ファイルがあれば
   `resolveBMSControlFlowWithDraws(json, play.randomDraws)` で遊んだ譜面を組み立て直せる（その譜面のために
   引かれていない draws は拒否します）ので、検証者は `chart.playFingerprint` を計算し直せます。どの制御行からも
   作られえない項目は `parseReplay` が拒否します。制御構文のない譜面では省きます。

判定数・EX スコア・コンボ・ゲージ値は **`results`** にだけあります。これは、エンジン自身が判定した結果の
キャッシュです。`native` がエンジンの結果（2 人プレイでは 1P の結果）、`secondPlayer` が 2P の結果です。`results` の
ないファイルも読めます。そのときは `resolveReplayNativeResult` が、プレイしたルールセットで判定し直して同じ結果を
出します。ほかのルールセットの結果は保存しません。2 つのエントリは同じ形で、`noteCount` はルールセットの
判定数（チャージノートは 2 と数える）、`djLevel` は常に入り、`score` はマネースコアを持つルールセット（LR2）の
ときだけ、`gauge.final` は丸めないゲージ値、`gauge.failedMidPlay` はサバイバルゲージが底を打ったことを表します。
同じ入力に対してエンジンとシミュレータは同じエントリになります。正本が入力列なので、後からルールセットを修正
しても、過去の全プレイを取り直しなしで再計算できます。

1 つの事実は 1 か所だけに置きます（[ADR 0076](./adr/0076-replay-one-place.ja.md)）。ファイルのほかの部分から分かること、
たとえばノートの数、入力の番号、ルールセットが補うデフォルト値は、別に書きません。ノートの数が必要なホストは
`countReplayNotes(chart)` を呼びます。`#CONDITIONAL` を持つ譜面では、`#DEFAULT` の分岐を採った譜面の数になります。

`results.*.minePoor` は `judge.poor` に含まれる LR2 の地雷被弾数です。判定ノートを消費せず、コンボも切りません。コース BP では判定済みノート数から地雷を除き、POOR として各被弾を1回数えます。エンジンのサマリーと結果スコアも同じ任意フィールドを持ちます。

`results.*.fullCombo` は、判定数だけではフルコンボかどうかが決まらないプレイで、その可否を記録します。記録があればランプはこの値で決まり、ほかのプレイでは省きます。全ノート GOOD 以上も引き続き必要です。記録するプレイは 2 種類あります。1 つは beatoraja FIVEKEYS/PMS で空 POOR を出したプレイです。エンジンとシミュレータが現在のコンボから確定するため、最初のノートより前の空 POOR は、その後のフルコンボを妨げません。もう 1 つは `#CONDITIONAL` ブロックを持つ譜面のプレイです。分岐のノート数は `noteCount` より多いことも少ないこともあるため、プレイが判定するノートをすべて取ったかどうかで決めます。コース結果も可否を保持し、コース全体のコンボがプレイした全ノートに届くという条件と合わせて判定します。

`results.*.judgedNotes` は、beatoraja の 9 KEY の規則で判定したプレイの、判定済みのノート数です。この規則では 1 つのノートにつくミスが [1 回まで](./player-judgment.ja.md#空打鍵candidate-なし-lr2-互換-空poor) なので、BAD のノートは残ってもう一度判定され、ミスのついたノートは POOR なしで通り過ぎます。そのため、判定数を合計してもノート数になりません。BP に加える未判定のノートは、この値から求めます。ほかのプレイにはありません。

`results.*.playedNoteCount` は、`#CONDITIONAL` ブロックを持つ譜面のプレイが判定するはずだった数です。`noteCount` のうち `#DEFAULT` の枝のノートを、採った枝のノートに置き換えて数えます。評価しないまま終わったブロックは `#DEFAULT` の枝として数え、ルールセットが判定しないノート（plugout の AUTO SCRATCH）は含めません。BP と LR2 のコースのクリア判定では、未判定のノートをこの数から求めます。ほかの譜面の結果にはこのフィールドがなく、`noteCount` から求めます。

### 入力ソース

`play.inputSources`（必須）は、プレイが使った物理的な入力を、最初に現れた順に `id` で番号付けして並べます。どの入力
イベントも `source` でそのひとつを指します。キーボードのキー、コントローラーのボタン、タッチの領域、ターンテーブルの
2 つの回転方向は、ひとつのモデルを共有します（#605、[ADR 0040](./adr/0040-replay-input-sources.ja.md)）。

```jsonc
"play": {
  "inputSources": [
    { "id": 0, "kind": "key", "device": "keyboard", "label": "shift-left" },
    { "id": 1, "kind": "key", "device": "keyboard", "label": "ctrl-left" },
    { "id": 2, "kind": "turntable", "device": "controller", "label": "tt", "direction": "up" },
    { "id": 3, "kind": "turntable", "device": "controller", "label": "tt", "direction": "down" },
    { "id": 4, "kind": "button", "device": "touch", "label": "z" }
  ],
  "analogScratch": { "algorithm": "be-music/1", "thresholdTicks": 2, "stopMs": 100 }
}
```

- `kind`: `key` と `button` はデジタル入力、`turntable` はターンテーブルのひとつの回転方向で、`direction`（`up` か
  `down`）が必須です。デバイスが軸を報告しても 2 つのボタンを報告しても、ターンテーブルは常に 2 つのソースです。
- `device` は大まかな種別だけです。`keyboard`、`controller`、`touch` のいずれかです。`label` は正規化した名前（空白を
  含まない小文字の印字可能 ASCII、32 文字以内）です。キーボードのキーの最初のトークン（`'shift-left'`、`'z'`）、タッチ
  領域のレーンのキー、コントローラーの `b1` / `tt` などです。ラベルにデバイスを識別するデータを入れることはありません。
- `deviceName`（省略可）は、ホストが報告したデバイス自身の名前です。ブラウザーの `Gamepad.id` で、多くはベンダー ID と
  プロダクト ID を含みます。プレイヤーが選んだときだけ記録します（Web プレイヤーの「Record device names in
  replays」、`ReplayRecordingOptions.includeDeviceNames`。既定はオフ）。記録したときは、Scoreboard への送信も含めて
  リプレイと一緒に渡ります。キーボードとタッチには名前がありません。ソースの同一性には含めず、判定でも読まないので、
  同じプレイは名前の有無にかかわらず同じ `inputs` を記録します。ソースは最初に見た名前を持ち続けます。プレイの途中で同じ
  スロットに別のコントローラーをつないでも、同じソースです。レコーダーは制御文字を除き、前後の空白を落とし、128 文字で
  切ります。シリアルは記録しません。
- レーンに割り当てた物理キーはそれぞれ独立したソースです。スクラッチレーンの Shift、Ctrl、Space は 3 つです。各レーンの
  タッチ領域はひとつです。
- `play.analogScratch`（省略可）は、ホストがアナログのターンテーブル軸を押下と解放に変えたときの、バージョン付きの
  アルゴリズム名とそのパラメータを、監査と表示のために記録します。ログには変換後のイベントを記録し、軸の生のサンプルは
  記録しません。シミュレータがアルゴリズムを実行し直すことはありません。

`parseReplay` は、id の重複、未知の `kind` や `device`、正規化した名前でないラベル、`direction` のないターンテーブルの
ソース（またはそれ以外のソースの `direction`）、空・128 文字超・制御文字や前後の空白を含む `deviceName`、表にない
`source` を指す入力を拒否します。`play.inputSources` のない
ログや、入力が `source` を持たないログは、推測せずに拒否します。ソースをチャンネルに変えるのは引き続きホストの役目で、レーンの選択は
引き続き `channels` が正本です。

### 判定ランクと TOTAL

`chart.judgeRank` と `chart.total` には、[Be-Music JSON](./json-spec.ja.md) と同じく、譜面に書かれたものを記録します。譜面に指定がなければ値を記録せず、各ルールセットが自分のデフォルト値を使います。

- `judgeRank.rank` は `{ value, unit }` です。`#RANK` の単位は `index`、bmson の `judge_rank` の単位は `percent`（100 = NORMAL）です。
- `judgeRank.defExRank` は BMS 譜面の `#DEFEXRANK` で、`#RANK` と両方あることもあります。どちらを読むかは、各ルールセットが決めます。
- `judgeRank.timeline` は `#EXRANKxx` の変更、`judgeRank.stageRanks` は [NONSTOP](#コースのリプレイ) のプレイの各ステージのランクです。
- `total` は `{ value, unit }` です。`#TOTAL` と v0.21 の bmson 譜面の `total` は `absolute`、ほかの bmson の `total` は `percent`（ルールセットのデフォルト値に対する百分率）です。

### プレイのルール

`play.rules`（必須）には、プレイに使ったすべてのルールを記録します。

```jsonc
"rules": {
  "ruleset": "lr2",
  "versions": { "lr2": "beta3 100201", "beatoraja": "0.9.0", "dx": "0", "plugout": "0" },
  "longNotes": 0
}
```

`ruleset` は、ライブのプレイを判定したルールセットです。`versions` には、各参照元のルールのバージョンをすべて記録します。プレイでは、選んだルールセットとは別の参照元のゲージやレーンオプションも使えるためです。`longNotes` は、ロングノートの扱いのリビジョンです。ほかの値を読んだときの扱いは、[バージョニング](#バージョニング)で説明します。

### プレイの終わり方

`play.end`（必須）には、プレイがどう終わったかを記録します。プレイヤーが途中でやめたときは、その時刻も記録します。

| `reason`               | プレイ                                                                                                | `timeUs` |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | -------- |
| `complete`             | 譜面の最後まで進んだか、`play.endOnFailure` のプレイでゲージが尽きた                                  | —        |
| `complete-at-reversal` | LR2 の負の BPM によって `chart.reversalActivationUs` で完了した                                       | —        |
| `quit`                 | ESC で投げた                                                                                          | 必須     |
| `quit-after-reversal`  | 負の BPM で譜面が止まったあとに離脱した。残ったノートは、プレイが最後まで進んだときと同じように数える | 必須     |

`timeUs` は、判定が済んでいた譜面時刻です。それより前の判定はすべて済み、それ以降は何も判定していません。再シミュレーションとリプレイはここで止まり、残りの譜面をミスにしません。投げたプレイは、ゲージの値にかかわらずクリアになりません（`isReplayGivenUp`）。

### プレイオプション

判定や譜面を決めるオプションは、`play` の中にそれぞれのフィールドがあります。オフだったオプションは記録しないので、書き方は 1 通りです。1P と 2P がそれぞれ持つ値は `{ p1, p2 }` です。

| フィールド                               | 値                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `autoScratch`                            | `{ p1, p2 }`。必須                                                                                                 |
| `gauge`                                  | `{ p1, p2? }`。必須。`p2` は 2 人プレイにだけあります                                                              |
| `randomLane`                             | `{ p1?, p2? }`。どちらの側もレーンを並べ替えなければ記録しません                                                   |
| `judgeAlgorithm`、`customJudge`          | beatoraja の判定アルゴリズムと CUSTOM JUDGE の倍率                                                                 |
| `gaugeAutoShift`、`bottomShiftableGauge` | ゲージオートシフトと、その下限のゲージ                                                                             |
| `anyKey`                                 | ANY KEY。`inputs` には各キー自身のレーンが残り、リプレイで割り当て直します                                         |
| `longNotes`                              | `{ modifier }`。ADD 系では `rate` も                                                                               |
| `longNoteOverride`                       | [Long Note Override](./play-options-modifiers.ja.md#long-note-override)                                            |
| `mines`                                  | `{ modifier }`。REMOVE では、外した地雷の数 `removed` も                                                           |
| `scroll`                                 | `{ modifier }`。REMOVE では `changed`、ADD では `section`・`rate`・`timeline`、SOFTLANDING では `timeline` も      |
| `sevenToNine`                            | `{ pattern, type, thresholdBPM, applied }`                                                                         |
| `battle`                                 | `{ mode, sourceVariant, tempo, assist: { p1, p2 }, scratch? }`。譜面に適用したバトルのモードと、変換前のプレイ種別 |
| `extraNotes`                             | `{ depth, scratch, changed }`。beatoraja の EXTRA NOTE                                                             |
| `lr2Extra`、`lr2Mania`、`lr2Gambol`      | LR2 の EXTRA MODE `{ level, tempo }`、4 つの譜面生成とそのシード、GAMBOL                                           |

`chart.notes` はこれらをすべて適用した後の譜面なので、リプレイやシミュレーションが抽選し直すことはありません。オプションが何を変えたかも、ノートから分かります。

- ADD 系のオプションが作ったロングノートは `generatedLongNote: true`（テンポが極端に速い箇所では、始点と同じマイクロ秒で終わり、`endTimeUs` が `timeUs` と等しくなることがあります）、LEGACY NOTE か REMOVE で終点を失ったノートは `tailRemoved: true` を持ちます（LR2 の ADD LONGNOTES が終点を付け直したノートは両方を持ち、NOTES DOUBLE によるその複製は `tailRemoved` だけを持ちます）。
- NOTES DOUBLE が作った複製は `doubled: true` を持ちます。DBLCOPY では、COPY が別のレーンに反転させたノートと、元のレーンも時刻も同じになることがあるためです。
- 生成した地雷は、`silent: true` と解決済みの `damage` を持ちます。テンポが極端に速く、複数の行が同じマイクロ秒に重なる箇所では、行の拍の位置 `beat` も持ちます。EXTRA NOTE は、各行の地雷が空けたレーンにノートを置くためです。
- 移動したノートは `sourceChannel`、Long Note Override が変えたノートは `sourceLNMode` を持ちます。
- 元のレーンも時刻も同じノートがレーンオプションで別々のレーンに分かれるか、オプションで一部だけがロングノートになると、2 つ目以降のノートに番号 `alternate` を付けます。LR2 の EXTRA MODE がノートのある場所に別の音を置いたときと、テンポが極端に速く複数の行が同じマイクロ秒に重なったときに起こります。違いはキー音だけで、リプレイはキー音を記録しないためです。

`scroll.timeline` には、抽選した速度を譜面の小節とオブジェクトの順に並べます。最初の点の時刻は 0 です。時刻を戻す STOP があると、点の時刻が 1 つ前の点より早くなったり、0 より前になったりすることがあります。

BATTLE-AS と、スクラッチを叩かない D-BATTLE は、スクラッチのレーンを背景で鳴らします。そのため `chart.notes` にはこのレーンのノートと地雷がなく、判定にも使いません。ただし、再生にはレーンにあったものが必要です。EXTRA NOTE は、それを見てノートを置くレーンとキー音を決めます。LR2 は、背景に回った地雷の位置で `#WAV00` を鳴らします。そこで、ロングノートの ADD 系か地雷のオプションがランダムに置く可能性のあるプレイでは、このレーンに置いたロングノートと地雷を `chart.backgroundNotes` に記録します。形は `chart.notes` と同じで、`type` は `long` か `mine` です。空の配列は、何も置かなかったことを表します。古いリプレイにこのフィールドはありません。その再生では、地雷の音は鳴りません。EXTRA NOTE は鍵盤のノートに合う置き方を探すので、合う置き方が複数あると、プレイと違う音が鳴ることがあります。

ノートから分からなくなる 3 つの値だけは、オプションのフィールドに記録します。REMOVE が外した地雷の数、SCROLL の REMOVE に外すものがあったか、EXTRA NOTE が音をレーンに置いたか、です。どれも[アシストの区分](./play-options.ja.md#アシストと記録の方針)を決めます。Scoreboard は、初めの 2 つを譜面と照らし合わせます（[検証の層](./scoreboard.ja.md#53-検証レイヤー)）。EXTRA NOTE のプレイは譜面そのものが変わるので、照らし合わせません。`chart.headerBPM` と `chart.bpmRange` は、テンポで譜面を分類するオプションが読むヘッダ BPM と BPM の最小・最大を保持します。

`play.options` には、プレイヤーが選んだそれ以外のオプションを記録します。名前は決めていません。どの結果にも影響せず、自分のフィールドを持つオプションの名前があれば拒否します（[プレイヤーが見ていたもの](./replay-browser.ja.md#プレイヤーが見ていたもの)）。

**ロングノート。** ノートの `lnMode` は演奏した種別です。Long Note Override が変えたノートには、譜面が指定した種別を `sourceLNMode` に残します。`resolveReplayNoteStatistics`（`@be-music/player-engine/replay`）は、種別ごとのノート数と判定数を、譜面のとおり、演奏したとおり、実際に通った `#CONDITIONAL` の枝だけ、の 3 通りで数えます。`countReplayNotes` はノートの数、結果の `noteCount` は判定の数です。

**2 人プレイ。** 2 人プレイ（`play.battle.mode: "COUPLE"` または `"TWO-PLAYER"`：LR2 の BATTLE、または名前を言ってはいけないあのゲームの 2 人プレイ）は、両プレイヤーの押下を 1 本の `inputs` に記録し、それぞれ自分の側のチャンネル（`1x` / `2x`）に載せます。`results.native` は 1P、`results.secondPlayer` は 2P の結果で、形は同じです。`play.gauge.p2` は 2P のゲージです。ログの再シミュレーションは、ライブのプレイと同じく各サイドを個別に判定します。

時刻は譜面ゼロ基準の整数マイクロ秒です（エンジンのノート時刻と同じ t = 0）。記録した入力が実際にどこまで細かいかは、入力イベントの時刻の精度で決まります。ブラウザーはこの時刻を粗くしますが、デプロイ版の player のような cross-origin isolated なページでは粗くする度合いが小さくなります（Chromium では 5 µs、それ以外では 100 µs）。ただし多くの場合は、入力デバイスのポーリング（125 Hz で 8 ms、1000 Hz で 1 ms）が先に精度の上限になります。

TypeScript 型・シリアライザ・防御的パーサは
[`packages/player-engine/src/replay/format.ts`](../packages/player-engine/src/replay/format.ts)（`@be-music/player-engine/replay`）
にあります。推奨拡張子は `.bmplay.json` です。

## 記録

記録はエンジン側が担い、全ホスト（ブラウザの LR2 / beatoraja シーン、将来の TUI 採用）が 1 つの実装を共有
します。`PlayerOptions.onReplayRecorded` を設定すると記録が有効になり、エンジンは prepared chart を
スナップショットし、判定対象の押下（`lane-input`）と解放（`kitty-state` の解放。解放を伝えない入力では
エンジンが推定した解放、[解放のない入力](#解放のない入力)）を `pressedAt` 補正済みの譜面相対時刻で記録し、空 POOR を native キャッシュ用にカウントし、`autoPlay` / `manualPlay` の解決直前
（ESC 中断時を含む）に組み上がった `BeMusicReplay` をコールバックへ渡します。すべてのノートの判定が済んだあとの
ESC は中断ではありません。ホストが `holdAfterChart` を早めに放し、判定するものがなくなった時点でプレイは完了として
終わります。エンジンが知り得ない
ホスト側設定（選択ゲージ、レーンオプションのラベル、DP FLIP、`play.options` のオプション、fingerprint の
計算元になる元の譜面）は `PlayerOptions.recordReplay` で渡します。`#RANDOM` / `#SWITCH` の draws は、エンジンが
もともと必要とする `PlayerOptions.randomDraws` から取ります。

エンジンは押下と解放を、取り出したときに時刻づけします。そのときに読んだプレイクロックから、イベントの `pressedAt`
がウォールクロックでどれだけ前かを差し引いた時刻で、直前に取り出した入力より前にはしません。プレイクロックは
オーディオクロックに従い、オーディオクロックはレンダリングの単位ごとに進みますが、ウォールクロックはなめらかに
進みます。そのため、ある入力のすぐあとに取り出した入力が、それより古く読めることがありました。入力は起きた順に
エンジンへ届くので、この下限が取り除くのはそのずれだけです。短いタップが押下より前に解放を記録することは
なくなりました。

押下と解放は、リプレイに記録する時刻で判定します。入力は、その時刻を過ぎたティックのあとにエンジンへ届くことが
あります。そのティックが、見逃し、Hell Charge のゲージの刻み、FREE ZONE の終わりをすでに確定していることもあります。
エンジンは確定した判定を変えず、入力を、最後に確定した判定の 1 マイクロ秒後の時刻で判定して記録します。間に確定した
判定がなければ、入力自身の時刻を使います。そのため、再判定はプレイ時と同じ順で入力と判定を適用します。入力の時刻が
動く幅は、届くまでの遅れ以下で、ふつうは数ミリ秒です。LR2 と beatoraja も、確定した判定を取り消さず、遅れた入力を
待ちません。LR2 は、入力を読み取ったループの時刻で判定します
（[OpenLR2 `LR2f.cpp` L12613–L12629](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12613-L12629)）。
beatoraja は、入力自身の時刻で判定しますが、同じノートを二度は判定しません
（[`JudgeManager.java` L346–L401](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L346-L401)）。

各ログはトップレベルに、記録したソフトウェアを表す **`recorder`**（`{ name, version, build, engine, platform }`）
を持ちます。アプリ側の項目はホストが `recordReplay.recorder` で宣言し（ブラウザプレイヤーは
`name: 'be-music-web'`、プレイヤーのパッケージバージョン、短縮したソースコミットを `build`、`platform: 'web'` として
渡します）、`engine` にはプレイを実行した `@be-music/player-engine` のバージョンを recorder が必ず書き込みます。値は
自己申告であり、記録側のバグが見つかったときにどのビルドが書いたログかを判別するための情報で、ログを信頼する
根拠にはしません。このフィールドが追加される前に書かれたログには含まれません。

ブラウザプレイヤーでは:

- どのプレイ画面（`createPlayScene`）も、記録したログを `on.finish(result, replay)` に渡します。途中で抜けたプレイのログは
  `waitForReplay()` で待ちます。
- プレイヤーはリザルトシーンのマウント時に `<タイトル>-<タイムスタンプ>.bmplay.json` を自動ダウンロードします。
  Options ダイアログ の **Library & records** フォルダにある **Auto-download replays** チェックボックス（デフォルト OFF）で制御します。リプレイ関連
  オプションは曲の開始時にラッチされ、曲の途中では変更できません — プレイ中はコントロールが disabled
  になり、曲開始時点の値がそのプレイに適用されます。

設定は [Options ダイアログ](./player-browser.ja.md#options-ダイアログ) を参照してください。画面の再現範囲は [プレイヤーが見ていたもの](./replay-browser.ja.md#プレイヤーが見ていたもの) で説明します。

### 解放のない入力

kitty キーボードプロトコルのない端末は、キーを 1 回の押下として送り、押し続けているあいだは押下を繰り返し送ります。
解放は伝えません。入力が解放を伝えるかどうかは、入力ランタイムがプレイの前に宣言します
（`PlayerInputRuntime.reportsKeyReleases`）。

- ブラウザの入力ランタイムは、常に宣言します。
- TUI は、同じプロセスの以前のプレイで端末が kitty キーボードプロトコル（Windows では win32-input-mode）に応えていれば
  宣言します。
- それ以外では、エンジンが最初の `kitty-state` コマンドから判断します。

解放を伝えると宣言した入力のプレイは、最初のキーからキー状態の入力として判定します。それ以外では、入力が解放を
伝えるまで（`kitty-state` コマンドが来るまで）、エンジンは各キーを離した時刻を推定し、判定とリプレイに通常の
押下と解放を渡します。

- 離されているレーンへの押下は、キーが押されたことです（`down`）。
- レーンは押下のたびに猶予のあいだ押されたままです。ロングノートの始点を叩いた押下のあとは 380 ms（端末の
  リピートが始まるまでの遅れ）、それ以外は 120 ms で、プレイの開始時のテンポでのクロックで数えます。
- 押されているレーンへの押下は、そのレーンのロングノートを押し続けているとき、または離したロングノートの
  終わりより前で届くノートがないときは、押し続けているキーの繰り返しです。レーンは押されたままで、記録しません。
  それ以外は新しい押下（猶予より速い連打）で、`down` として記録します。
- 離されているレーンへの押下で、離したロングノートのキーの繰り返しであるものは、押下ではありません。
- レーンの猶予が繰り返しなしで切れると、その瞬間にキーが離されたことになります。`inferred: true` の付いた `up` で、
  エンジンがいつ気づいても、その時刻で判定します（ルールセットの解放の規則。beatoraja の解放の猶予も含みます）。

判定はログに記録したのと同じ入力を受けるので、リプレイとプレイのルールセットでの再シミュレーションはライブの
プレイと同じ結果になります（`driver-drift.test.ts` が、各ルールセットでロングノートの各モード、キーの繰り返し、
連打、地雷について確かめます）。判定そのものはキー状態の入力だけを受けます。レーンは押下から解放まで押されています。

こうした入力から記録したログは解放を
持つので、ライブのプレイ、リプレイ、シミュレータは一致します。

## 互換ルールセット

**このプレイヤーは独自の判定ロジックを持ちません。** すべてのライブプレイは 4 つの互換ルールセット
`'lr2'`（デフォルト）/ `'beatoraja'` / `'dx'` / `'plugout'`（[ADR 0044](./adr/0044-plugout-ruleset.ja.md)）のいずれかで動作し（`PlayerOptions.judgeRuleset`）、
判定に関わる決定はすべてルールセットが所有します。

- 判定幅（符号付き・文脈別: 鍵盤 / スクラッチ、通常ノート / ロングノート終端）。LR2 の `#EXRANKxx` タイムラインを含む
- 押下がどのノートを取るか（`lowest` / `combo` / `duration` / `score`）と LR2 のタップを前方へ再判定する連鎖
- ロングノートの始点・終点・ゲージの刻みの判定方法。種別（LN、CN、HCN、HLN）自体は、どのルールセットでも譜面が決めます
  （[ADR 0063](./adr/0063-long-note-kinds.ja.md)）。
- 空 POOR の窓と、コンボが切れるかどうか
- ゲージの種類とカーブ、TOTAL のデフォルト、guts 緩和、クリア判定
- スコア計算式と EX-SCORE の分母

同じテーブルがライブエンジンとリプレイシミュレータの両方を駆動し、等価性テスト
（[`equivalence.test.ts`](../packages/player-engine/src/replay/equivalence.test.ts)）が同一の記録入力列を両者に流して
判定が 1 つずつ一致することを要求します。選択値は `play.rules.ruleset` として記録され、リプレイは自動的に同じ
ルールセットを再適用します。

ゲージ選択は独立したオプション（`PlayerOptions.gauge`）で、LR2 の名前（`GROOVE` / `EASY` / `HARD` / `DEATH`）
で指定します。各ルールセットが自分のラインナップへ対応付けます（`GROOVE` は beatoraja の `NORMAL`、`DEATH` は
`HAZARD`。名前を言ってはいけないあのゲームに HAZARD 相当は無いため、出典のない `DEATH` はコース以外ではエラーにします）。

`bms-player` では `--ruleset <lr2|beatoraja|dx|plugout>` と
`--gauge <GROOVE|EASY|HARD|DEATH|DEATH-CORRECTED>` で指定できます。出典を指定するゲージは `--gauge <source>:<NAME>`（`lr2:HARD`）です。

## LR2 / beatoraja / DX Mode リザルトの再現

`@be-music/player-engine/replay` の `simulateReplay(replay, { ruleset })` が 1 ルールセットで入力列を再生し、
`simulateReplayRulesets(replay)` が 4 つ全てを実行します。表にない `plugout` の規則は [ADR 0044](./adr/0044-plugout-ruleset.ja.md) にあります。判定幅・ノート選択・ロングノート仕様・
空 POOR・ゲージ表がルールセットごとに異なります。定数の出典は
[`packages/player-engine/src/ruleset/definitions.ts`](../packages/player-engine/src/ruleset/definitions.ts) に記載しています。

| 項目                  | LR2 (`lr2/0`)                                           | beatoraja (`beatoraja/0`)                                               | DX Mode (`dx/0`)                                                     |
| --------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 出典                  | lr2oraja / OpenLR2                                      | beatoraja master                                                        | コミュニティ実測 (https://iidx.org)                                  |
| 判定幅（RANK NORMAL） | ±18/±40/±100/±200 ms                                    | ±15/±45/±112.5/late 210 · early 165 ms（7K, judgerank 75 %）            | ±16.67/±33.33/±116.67/±250 ms                                        |
| ランクスケーリング    | LR2 アンカー補間、BAD 固定                              | judgerank 線形、空 POOR 窓固定                                          | なし                                                                 |
| ノート選択            | Lowest + multi-BAD 連鎖                                 | Combo（デフォルト。duration / lowest 選択可、score はシミュレータのみ） | Lowest                                                               |
| ロングノート          | ノート自身の種別（LN、CN、HCN、HLN）                    | 同じ                                                                    | 同じ                                                                 |
| 空 POOR 窓            | 早側のみ 1000 ms                                        | late 150 / early 500 ms（7K）                                           | 未測定 — beatoraja の窓を代用                                        |
| CN の離しの判定幅     | GOOD の窓の中は PGREAT、BAD は ±200 ms まで             | モードごとのロングノート終端の表                                        | ±200 ms 以内は PGREAT のみ、BAD は +220 / −280 ms まで（範囲は暫定） |
| 空 POOR でコンボ切断  | しない                                                  | 5K / PMS のみ                                                           | しない                                                               |
| ノートにつくミス      | 何度でも                                                | 何度でも。PMS は 1 回までで、BAD のノートは残る                         | 何度でも                                                             |
| マネースコア          | `(4·PG + 2·GR + GD) × 50000 / notes`                    | —                                                                       | —（BISTROVER で廃止）                                                |
| ゲージ                | lr2oraja LR2 表（2 % 未満即死、32 % 未満ダメージ ×0.6） | beatoraja ネイティブ表                                                  | https://iidx.org 表（a 値回復、HARD は 30 % 以下でダメージ半減）     |

EX スコアは全ルールセットで PGREAT × 2 + GREAT × 1、DJ LEVEL は 名前を言ってはいけないあのゲームの 9 分率です。どのルールセットでも、
CN と HCN は始点・終端の 2 判定ノート、LN と HLN は 1 判定ノートとして数えます（各ルールセットの分母は
`result.noteCount` が報告します）。

### ほかのルールセットでの再判定

`simulateReplay` は与えられたものをそのまま判定します。`rejudgeReplay(replay, { ruleset })`（複数のルールセットには
`rejudgeReplayRulesets`、コースリプレイには `rejudgeCourseReplay`）は先に [ADR 0019](./adr/0019-source-qualified-option-values.ja.md)
の規則を適用し、3 つの結果のどれかを返します。Scoreboard と `bms-replay` はこれを使います。

```mermaid
flowchart TD
  replay["リプレイと対象ルールセット"] --> readable{"対象が読める?"}
  readable -->|いいえ| skipped["not-simulated と理由"]
  readable -->|はい| failed{"プレイは失敗で終了?"}
  failed -->|いいえ| full["simulated"]
  failed -->|はい| cut["失敗した所まで判定"]
  cut --> survives{"対象のゲージは残る?"}
  survives -->|いいえ| full
  survives -->|はい| truncated["truncated"]
```

- **not-simulated** と理由（`findReplayNotSimulatedReason`）: 参照元のないゲージが対象に定義されていない場合は
  `gauge` です（beatoraja での `P-ATTACK`、LR2 での `EX-HARD` と `ASSIST-EASY`、コース以外の DX Mode での
  `DEATH`）。似たゲージには読み替えません。`DEATH-CORRECTED` は `DEATH` があるルールセットで定義され、`DEATH` として
  読みます。CUSTOM JUDGE を使ったリプレイは、CUSTOM JUDGE が
  beatoraja だけのものなので `custom-judge` です。ゲージオートシフトは理由にならず、対象のゲージの並びで持ち越します
  （[プレイオプション](./play-options-modifiers.ja.md#ゲージオートシフト)）。
  ゲージが尽きた所で終わった可能性があり（`play.endOnFailure`）、プレイしたルールセットにそのゲージがない場合も、
  どこで終わったかが分からないので `gauge` になります。参照元つきのゲージ（`play.gauge.p1: "lr2:P-ATTACK"`）
  は、その参照元のゲージ、ラダー、コースゲージで再判定し、結果の `gauge.source` に参照元を記録します
  （[ADR 0019](./adr/0019-source-qualified-option-values.ja.md)）。
- **truncated**: サバイバルゲージが空になった所でプレイが終わり（`play.endOnFailure`）、対象のゲージならそこを
  生き残る場合です。判定はその時点（`stoppedAtUs`、プレイしたルールセットのゲージが空になった時刻）までで、
  入力を補ったり、その後のノートを見逃しにしたりしません。コースも、プレイしたルールセットで失敗した
  ステージで止まり、対象のゲージならそこを生き残る場合と、投げたステージで止まり、対象のコースゲージならそこから
  先へ進む場合（LR2 のもの。[コース — ゲージが尽きたら終わる](./course.ja.md#ゲージが尽きたら終わる)）に同じく truncated に
  なります。投げたステージでランを終えるゲージで再模擬したコースは、そのステージで止まります。truncated の結果は
  順位が付きません。
- **simulated**: それ以外です。同じ時点までに対象のゲージも空になる場合を含みます。

`SimulateReplayOptions.onFailure` は、サバイバルゲージを最初に空にした判定の譜面上の時刻を受け取ります。
[#933](https://github.com/nulltask/be-music/issues/933) で追跡しています。

### 再現度に関する注意

- LR2 ルールセットは lr2oraja に従い、OpenLR2 の書き起こしと相互検証しています。両者が食い違う LN 頭の
  見逃し POOR 閾値は lr2oraja の挙動を採用しています。DEATH ゲージは lr2oraja の beatoraja 由来の `HAZARD_LR2` 表では
  なく LR2 本体に従います（回復なし、空 POOR は減少なし）。
- 名前を言ってはいけないあのゲームの内部仕様は非公開です。判定幅・ゲージ表・DJ LEVEL 境界は現在のコミュニティ実測の合意値です [C]。
  空 POOR 窓と CN 終端窓は未測定の暫定値で、beatoraja のミス窓と SEVENKEYS のロングノート終端窓を借りています。これは beatoraja の根拠 [V] で、
  このゲームの根拠ではありません（[#1189](https://github.com/nulltask/be-music/issues/1189)）。HCN のゲージ tick は実測されている
  16 分音符間隔の代わりに固定 200 ms を使用しています。「ほぼ一致」は期待できますが、ビット単位の
  完全一致は保証されません。
- beatoraja は FIVEKEYS、SEVENKEYS、PMS、KEYBOARD のゲージ表とモード別のデフォルト TOTAL を使います。エンジンのフレームは PMS の最大値 120 を含む実際の範囲を持ち、リプレイの `gauge.final` と結果のゲージはその最大値に対する百分率です。PMS の「1 ノートにつき空 POOR 1 回」規則は未対応です。
- リプレイは解決済み譜面を保存するため、プレイヤー間の `#RANDOM` やレーンシャッフルの実装差は
  再シミュレーションに影響しません。
- 解放のない入力のプレイは、エンジンが推定した解放を記録するので（[解放のない入力](#解放のない入力)）、判定した
  とおりにリプレイ・再シミュレーションできます。

## コースのリプレイ

コース 1 回分は **コースのリプレイ**（`format: 'be-music-course-replay'`、`*.bmcourse.json`）1 つに記録します。コース（`name`、`kind`、`constraints`、`trophies`。順位付けしてはいけないコースには `release: false`）と、ステージごとのエントリを順に持ちます。

- 到達したステージは `{ played: true, replay }` で、そのステージ自身の完全なリプレイです。その `play.course` はコースの種類と制約、前のステージが残した状態 `carryIn` を持つので、`extractCourseStage(log, index)` が返すログは単体で再生・再シミュレーションできます。
- 到達しなかったステージ（失敗したステージより後）は `{ played: false, facts }` で、ルールセットがノート数を数えるのに必要な譜面の事実と、わかる場合は譜面ファイルのハッシュ（`sha256`、`md5`）と譜面フィンガープリント（`chartFingerprint`。遊んだステージの `chart.chartFingerprint` と同じもの）を持ちます。フィンガープリントは省略できますが、それがないプレイはコースを特定できず、ランキングに載りません。

```mermaid
flowchart TD
  log["コースのリプレイ"] --> s1["stages[0]: 到達<br/>ステージのリプレイ"]
  log --> s2["stages[1]: 到達<br/>ステージのリプレイ (carryIn)"]
  log --> s3["stages[2]: 未到達<br/>譜面の事実"]
  s2 -->|extractCourseStage| single["単曲のリプレイ"]
```

`simulateCourseReplay(log, { ruleset })` はコースの結果を導き直します。2 ステージ目以降は、記録された `carryIn` ではなく、**シミュレーションした**前のステージが残した状態（ゲージオートシフトでは対象のゲージすべての値）から始め、ライブのプレイと同じく、ゲージが尽きた最初のステージでコースを止めます。ESC で投げたステージ（`play.end`）は、LR2 がコースの途中で投げたプレイを記録するのと同じく、ゲージにかかわらずコースを落ちたものにします。結果（`ReplayCourseResult`）は、遊んだステージの判定・FAST / SLOW・EX スコアを合計します。ノート数は全ステージで数え、判定されなかったノートはすべて BP（`missCount`）に加え、コース全体の最大コンボと最後のステージのゲージを取り、コースのランプとトロフィーを決めます（[コースと段位認定](./course.ja.md) を参照）。`createCourseReplay` は、ホストが記録したステージのログからコースのログを組み立て、エンジン自身のコース結果を `results.native` としてキャッシュします。このランプは、ステージを判定したルールセットで決めます。結果のないファイルでは、`resolveCourseReplayNativeResult` がコースを判定し直します。`resolveCoursePlayedRuleset(log)` はそのルールセットを返し（NONSTOP では結合したプレイのもの）、ステージごとに違えば `undefined` を返します。スコアボードはそのルールセットで順位を付け、ホストはそのルールセットの自己ベストに記録します。1 つの結果のランプは `resolveRulesetResultLamp(result, ruleset)` で、ランプ、コースのランプの規則、BP は `@be-music/player-engine/ruleset` の定義です（`resolveClearLamp`、`resolveCourseClearLamp`、`resolveMissCount`）。

**コースの識別。** `computeCourseFingerprint({ kind, constraints, stageChartFingerprints })` は、コースの種類、制約（`normalizeCourseConstraints` の読み方で正規化して並べ替えたもの）、各ステージの譜面フィンガープリントを順に並べたものから、コースを `bmcourse0:<sha256>` で表します（[fingerprint-spec.ja.md 8 章](./fingerprint-spec.ja.md#8-コース-fingerprint)）。NONSTOP コースは、ステージ間のつなぎ方（最後のステージの後に書かれたものは何もつながないので除きます）と配置モード（`intended` または `lr2`）も含めます。これらが実際に遊ぶ結合譜面を決めるからです。名前とトロフィーは含めません。そのため `.lr2crs`、beatoraja のコースファイル、難易度表のどれから読んだコースでも、譜面が同じなら同じキーになり、ランダムコースも抽選後は固定のコースと同じように扱われます。`computeCourseReplayFingerprint(log)` はログからステージのフィンガープリントを読み（遊んだステージも到達しなかったステージも読むので、失敗したプレイにもキーがつきます）、1 つでも欠けていれば `undefined` を返します。`checkCourseReplayEligibility(log)` は `checkReplayEligibility` のコース版です。遊んだステージはそれぞれ単曲と同じ確認を通る必要があり（ここではこのコースの種類のステージであることが拒否理由ではなく条件です）、遊んだステージが先に並び、どのステージのアシストもそのプレイの印になります。中断してよいのは最後に遊んだステージだけです。これは ESC で投げたプレイで、落ちたプレイとして数えます。

**NONSTOP のプレイ。** LR2 の NONSTOP コースは、つないだ 1 本の譜面として遊びます（[コースと段位認定](./course.ja.md#nonstop-コース) を参照）。そのため、コースのリプレイは `stages` の代わりに `nonstop` を持ちます。両方あるファイルは拒否します。`buildNonstopCourseReplay`（`@be-music/player-engine/course`）が、つないだプレイから書きます。

- `nonstop.replay`：つないだ譜面のプレイの記録そのものです。ファイルに入っているプレイはこれだけで、`simulateCourseReplay` はコースの結果をここから出します。判定、ゲージ、最大コンボはこのプレイのもので、BP には判定されなかったノーツをすべて数えます。
- `nonstop.connections` と `nonstop.placement`：譜面をどうつないだか。
- `nonstop.stitch`：譜面をつないだ結合規則のバージョン（`NONSTOP_STITCH_VERSION`）。結合規則が変わっても、つないだ譜面を同じように作り直せるようにするためのものです。リーダーが知らない規則のリプレイは拒否します。コースのフィンガープリントには含めないので、結合処理を直してもそのコースのランキングは変わりません。
- `nonstop.stages`：コースのステージごとに 1 件です。ステージの譜面（`chart`。ハッシュ、譜面フィンガープリント、曲名など）と、ステージがプレイのどこにあったか（`offsetUs`、担当区間 `windowStartUs` / `windowEndUs`、FIT の `rate`）と、つなぐ前にそのステージの譜面を解決した `#RANDOM` / `#SWITCH` の抽選結果（`randomDraws`。単曲の `play.randomDraws` と同じ形で、制御構文のない譜面では省きます）を持ちます。ステージの譜面とこの抽選結果があれば、つないだ譜面を作り直せます。
- `nonstop.noteStages`：プレイの各ノーツがどのステージのものか。`chart.notes` と同じ順に並びます。`resolveNonstopNoteStages` が、つないだ譜面のステージ別のキーから求めます。2 つのステージのノーツが同じ時刻にあるときはレーンで見分けます。

```mermaid
flowchart TD
  course["コースのリプレイ"] --> kind{"NONSTOP？"}
  kind -->|いいえ| stages["stages: ステージごとのリプレイ"]
  kind -->|はい| nonstop["nonstop.replay: 1 回のプレイ"]
  nonstop --> split["splitNonstopReplay"]
  split --> cut["ステージごとのリプレイ<br/>（必要なときに作る）"]
```

到達したステージを単独で読みたいときは、`splitNonstopReplay` がプレイから切り出します。`listCourseStageReplays` は、どちらのコースでもステージのリプレイを並べます。NONSTOP コースのステージの結果は、切り出したステージを、対象のルールセットで判定したものです。持ち込む状態も、そのルールセットでシミュレーションしたプレイのものです。切り出したステージは、次のようになります。

- ノーツを含むすべての時刻（入力、判定ランクの変更、LR2 の反転、オプション・表示・テンポの変更）は、ステージ自身の 0 から数えます。遊んだときの FIT で変速した速さのままにします（`play.course.rate` に変速率を記録します）。
- 打鍵は同じレーンで最も近いノーツのステージに、離鍵はその打鍵と同じステージに振り分けます。LR2 の反転より後の打鍵は、判定に使われた時刻で振り分けます。
- `play.options`、`play.view`、`play.tempo` は、ステージの担当区間が始まった時点の値です。変更の記録には、その区間での変更だけが入ります。
- `play.randomDraws` は、ステージの譜面を解決した抽選結果です（`nonstop.stages` と同じもの）。
- `play.course.carryIn` は、そのステージが始まったときのプレイの状態です（ステージの担当区間の始まりまでプレイをシミュレーションして求めます）。
- `play.course.gaugeNotes` は、プレイ全体のノーツ数をノーツの種類ごとに持ちます。プレイは 1 本のゲージで進み、LR2 の HARD のダメージなどのゲージの増減量は、ステージ自身のノーツ数ではなくこの数から決まります。

- `chart.chartFingerprint` にステージの譜面を記録します。到達しなかったステージの `chartFingerprint` と同じく、これでほかのコースと同じようにコースを特定できます。

このため `extractCourseStage` は、どちらのコースでも、単体で再生できる単曲のログを返します。ただし、つなぎ目では判定がつないだプレイと違うことがあります。

`checkCourseReplayEligibility` は、NONSTOP のプレイをつないだプレイで確かめます。つないだプレイは単曲と同じ確認を通り（オートプレイは拒否し、ESC で投げたプレイは落ちたプレイとします）、`play.course.kind: 'nonstop'` を持っている必要があります。`nonstop.stages` の各ステージは譜面を記録している必要があります。結果は、つないだプレイのフィンガープリントを `nonstop` に持ち、`stages` は空です。ステージは単体で遊んだものではないので、検証する側はステージの譜面から作り直します（記録した抽選結果、コースの制約、記録したつなぎ方・配置・結合規則で `prepareNonstopCourse` し、`resolveNonstopRun` を求めます。[コースと段位認定](./course.ja.md#nonstop-コース) と [スコアボードの設計](./scoreboard.ja.md#61-コースのランキング) を参照）。

NONSTOP のリプレイは、FREE ZONE を 1 つの採点単位として再構築します。

bmson を含む NONSTOP の `chart.judgeRank.stageRanks` は、`table: "bmson"`（生の `judge_rank`）と `table: "bms-exrank"`（生の `#DEFEXRANK`）も受け付け、時刻0の初期エントリーを持ちます。LR2 と beatoraja は、BMS でも bmson でも、NONSTOP のリプレイをステージ別のランクで判定します。NONSTOP のリプレイは `table: "bms-exrank-change"`（ステージ自身の `#EXRANKxx` の変更、チャンネル `A0`、`#DEFEXRANK` と同じ単位）も持ち、単体の譜面と同じく LR2 だけが適用します。`chart.sourceFormat` は `bms`、`bmson`、`lrx` のどれかで、LRX 譜面のランクと TOTAL は BMS 譜面と同じく読みます。`uncounted: true` の付いたノーツは、レーンの先頭にある LRX のチェインノーツです。どの ruleset も判定し、plugout と同じく `plugout` だけがノーツ数から除きます。

### コースのリプレイを再生する

ブラウザープレイヤーに `*.bmcourse.json` をドロップする（または **Open files** で選ぶ）と、記録されたプレイをそのコースとして再生します。LR2 と beatoraja がコースのリプレイを再生するのと同じです。LR2 beta3 はコースバーでスタートキーを 2 秒以上押し続けるか、スキンのボタン type 19 で始めます（OpenLR2 `LR2f.cpp` L11930-L11968、L10300-L10306）。beatoraja は REPLAY キーとリプレイのスロットで始めます。ここではファイルが入口ですが、再生は読み込んだログを受け取るので、ほかから読み込んだコースのリプレイ（Scoreboard）も同じように始められます。

```mermaid
flowchart TD
  drop["*.bmcourse.json をドロップ"] --> match{"全ステージの譜面がある？"}
  match -->|いいえ| dialog["足りない譜面を一覧"]
  match -->|はい| kind{"NONSTOP？"}
  kind -->|いいえ| stage["次のステージのリプレイを再生"]
  stage --> result["ステージのリザルト"]
  result --> stop{"記録はここで終わり？"}
  stop -->|いいえ| stage
  stop -->|はい| course["コースのリザルト"]
  kind -->|はい| stitched["記録どおりにつなぎ、nonstop.replay を再生"]
  stitched --> nonstop["NONSTOP のリザルト"]
```

- **全ステージの譜面が必要です。** 各ステージは、そのステージが示す譜面でライブラリと照合します（`listCourseReplayStageCharts`、`matchesCourseReplayStageChart`）。SHA-256 があればそれ、なければ MD5、それもなければ譜面フィンガープリントです。到達したステージもしなかったステージも同じ扱いで、LR2 の `coursePlayable` と beatoraja の `MusicSelector`（433-437）も、ステージの譜面が欠けたコースのリプレイは始めません。欠けていればダイアログで一覧を示し、何も始めません。
- **ステージは順に再生します。** 各ステージを、持ち込んだ状態（`play.course.carryIn`）とともにそれぞれのリプレイから、通常のコースの流れで再生します。コースの決定画面、各ステージのリザルト、最後にコースのリザルトです。LR2 がステージのリザルトを飛ばすのは AUTO のときだけでリプレイでは飛ばさず（`Main.cpp` M1280-M1310、M1376-M1379）、beatoraja も `CourseResult` の前に各ステージの `MusicResult`（179-212）を出します。AUTO で遊んだステージのリザルトは、通常の AUTO のプレイと同じく飛ばします。
- **記録されたプレイが止まったところで止まります**（`planCourseReplayPlayback`）。次のステージのプレイがログにあれば続け、最後に遊んだステージのあとで終わります。記録された結果やコースゲージのルールから、続くかどうかを決め直すことはありません。投げ出したステージは、通常のプレイと同じく、結果を FAILED として表示するか、表示しません（[course.ja.md](course.ja.md#ゲージが尽きたら終わる)）。コースのリザルトはエンジン自身の結果で、`results` のないファイルではコースを判定し直した結果です。
- **NONSTOP のプレイは 1 譜面として再生します。** LR2 が NONSTOP のコースを再生するのと同じです（`LR2f.cpp` L18116-L18117、`Main.cpp` M806）。記録どおりに（`nonstop.placement`、`nonstop.stitch`、各ステージの `randomDraws`）コースをつなぎ直し、`nonstop.replay` を再生します。
- **何も残しません。** コースのリプレイは、ステージやコースのベスト、ランプ、トロフィー、プレイ回数を更新せず、リプレイを保存せず、Scoreboard にも送りません。LR2 もリプレイのときはコースリザルトの保存から早く戻ります（`LR2f.cpp` L9599）。beatoraja の `CourseResult.updateScoreDatabase` はモードを確かめずに書くので、コースのリプレイでもプレイ回数やクリア回数が増えますが、Be-Music はこれに倣いません。
- **リザルトはリプレイであることを示します。** リプレイのプレイと、そこから続くすべてのリザルト（各ステージ、コース、NONSTOP）は `PlayResult.fromReplay` を持ち、LR2 スキンはプレイ画面とリザルト画面で REPLAY OFF（op 82）の代わりに REPLAY PLAYING（op 84）を点けます。LR2 も op 84 をリプレイの間ずっと点けたままにします（`LR2f.cpp` L4740-L4741）。
- 再生中の ESC は、ドロップしたリプレイと同じく再生を止めて選曲画面に戻ります。NONSTOP のリプレイでは F5 や R でもう一度再生します。ステージ（NONSTOP のリプレイでは結合した譜面）のノートの判定がすべて済んだあとは、ライブのプレイと同じく ESC でステージを終え、次のステージかリザルトへ進みます。

## CLI

`@be-music/player-terminal` は 2 つ目のバイナリ `bms-replay` を提供します。

```bash
pnpm replay -- results/Song-2026-08-17T10-00-00-000Z.bmplay.json
```

```
RULESET        EX     RATE     DJ   PG     GR     GD    BD    PR    EPR   FAST   SLOW   COMBO  SCORE   GAUGE
be-music/native 1180  83.10%  AA   ...
lr2/0          1180   83.10%   AA   ...                                          ...    140000  96.0% GROOVE CLEAR
beatoraja/0    1174   82.68%   AA   ...
DX Mode/0         1102   77.61%   AA   ...
```

オプション: `--ruleset=lr2,beatoraja,dx,plugout|all`、`--gauge=<id>`（ルールセット固有のゲージ上書き）、
`--algorithm=combo|duration|lowest|score`（beatoraja のノート選択）、`--json`。

## バージョニング

リプレイは `format: "be-music-replay"`、`version: "0.0.0"` で書きます。Be-Music JSON と同じく[セマンティックバージョニング](https://semver.org/lang/ja/)に従います。メジャーバージョン `0` は開発中のバージョンで、番号を変えずに互換性のない変更が入ることがあります。そのため `parseReplay` は、番号に加えて全体の形も調べ、読めないリプレイは推測せずに拒否します。次の各バージョンの最初の安定版の番号と、変えるときのマイグレーションは、[バージョンとマイグレーション](./versioning.ja.md)にあります。

| フィールド                                                     | 現在         | 表すもの                                                                                                               |
| -------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `version`                                                      | `"0.0.0"`    | リプレイとコースのリプレイの形式                                                                                       |
| `play.rules.versions`                                          | 上記         | 各参照元のルールのバージョン。LR2 と beatoraja は版の名前、版の名前がない `dx` と `plugout` は `"0"`                   |
| `play.rules.longNotes`                                         | `0`          | 各ノートの `lnMode` が、どのルールセットでも判定に使った種別であること（[ADR 0063](./adr/0063-long-note-kinds.ja.md)） |
| `nonstop.stitch`                                               | `0`          | NONSTOP コースをつないだ結合規則（[コースのリプレイ](#コースのリプレイ)）                                              |
| `chart.chartOptions.version`、`chart.chartPlayOptions.version` | `0`          | 譜面のオプションプログラム（[譜面の実効表示オプション](#譜面の実効表示オプション)）                                    |
| `results.*.ruleset`                                            | `lr2/0` など | 結果を計算したルールセットのリビジョン                                                                                 |

プレイに必要なフィールドがないリプレイと、最後の行以外のフィールドに別の値を持つリプレイは拒否します。すべてのバージョンを `0` にする前に記録したリプレイ（[ADR 0072](./adr/0072-versions-start-at-zero.ja.md)）と、バージョンが `"0.0.0"` ではなく数値の `0` のリプレイ（[ADR 0076](./adr/0076-replay-one-place.ja.md)）も、すべてこれにあたります。プレイヤーはファイルを読めないと表示し、Scoreboard は送信を受け付けません。どちらもリプレイを削除しません。

知らないフィールドがあるリプレイとコースのリプレイも、同じように拒否します。そのフィールドを書いたビルドが、それを使って判定した可能性があるためです（[ADR 0075](./adr/0075-replay-unknown-fields.ja.md)）。エラーには `play.customJudgment: unknown field` のように、フィールドの場所を書きます。知らないレーン、レーンモード、レーンオプションや、`true` を `"yes"` と書いた値のように、読む側が知らない値も拒否します。名前を決めていないのは、`play.options` と `play.optionChanges[].values` の中だけです。新しいフィールドは、それを読めるリーダーを先に出してから、プレイヤーが書くようにします。

実装しているのは、各ルールセットの現在のリビジョンだけです。再生と再シミュレーションでは保存された結果を使わず、現在の規則を適用します。`/0` のあいだはリリースごとに規則が変わることがあるので、あるリリースが保存した結果は、後のリリースの計算と違うことがあります。保存された結果は正ではありません。

### 再判定が従う規則

プレイしたルールセットで再判定すると、実際のプレイと同じ結果になります。形式の説明だけを読んでシミュレーターを書くと、次の規則を見落としやすくなります。

- **地雷。** `lr2` では、早い側の GREAT 境界の手前で押したときと、押したまま通過したときに爆発し、1 個につき POOR/BP を 1 回数えます。地雷のない `dx` は、LR2 の方針を自身の GREAT 窓で取り入れます。`beatoraja` では、通過するときにキーが押されている場合だけ爆発します。プレイでは、ノートと同じ位置の地雷とロングノートの中の地雷を外し、同じ位置に重なった地雷は 1 つだけ残します（[player 仕様 — 地雷](./player-spec.ja.md#地雷)）。
- **負の BPM。** 反転より後の入力は鏡映したクロックで判定し、そこにある地雷も、反転の時点でまだノートの後ろにある地雷も止まったままで、HCN と HLN のゲージの増減も反転で止まり、ノートを未判定のまま残したプレイは FAILED です。`beatoraja` では、ロングノートの離鍵マージンが反転のあとも進み、マージンの途中でプレイが終わればそこで確定します。
- **判定ランク。** 各ルールセットは、譜面に書かれたランクから判定幅を決めます（[判定ランクと TOTAL](#判定ランクと-total)）。`lr2` では、BMS 譜面の `#DEFEXRANK`（`chart.judgeRank.defExRank`）と `#EXRANKxx` が `#RANK 2` の判定幅を伸縮します。`resolveJudgeRankPercent` は表示用に 1 つの百分率を返しますが、これで判定するルールセットはありません。
- **DEATH。** `lr2` の DEATH ゲージは回復せず、空 POOR では減りません。
- **地雷の近くの押下**（`lr2`、`dx`、`plugout`）。レーンのオブジェクトを 1 つずつ扱います。レーンの次のオブジェクトが地雷の間、押下は地雷だけに向かい、未判定のノートの後ろにある地雷はそのノートを待ちます（[地雷](./player-spec.ja.md#地雷)）。
- **空 POOR**（`lr2`、`plugout`）。レーンの次の未判定ノートだけにつきます。`lr2` では、そのノートが 1 秒未満の先になければなりません。
- **続く BAD**（`lr2`）。BAD は、BAD 窓の中にあるレーンの次のオブジェクトへ押下を渡します。LN と地雷も含みます（[multi-BAD](./player-judgment.ja.md#空打鍵candidate-なし-lr2-互換-空poor)）。
- **9 KEY のノートにつくミスは 1 回まで**（`beatoraja`）。beatoraja の `JudgeProperty.PMS` と同じです（[空 POOR](./player-judgment.ja.md#空打鍵candidate-なし-lr2-互換-空poor)）。
- **LN の早い離し**（`beatoraja`）。`GOOD` 以上の離しは終点を過ぎたときに確定し、それまでにレーンを押し直すと取り消されます。終点で離しマージンが残っている `BAD` は `BAD` になります。
- **5 鍵と 10 鍵の EX-HARD**（`beatoraja`、およびすべてのルールセットの `beatoraja:EX-HARD`）。減少量は譜面によらず 10 / 20 / 10 です。
- **BATTLE AS** は、どのルールセットでも ASSIST として扱います。
- **2 つのキーで押しているスクラッチレーン**（`lr2`、`dx`、`plugout`）。最後のキーを離したときに離したことになります。LR2 がターンテーブルの 2 方向をひとつのボタンとして読むためです。
- **ロングノートに隠れるノート。** プレイでは、同じレーンのロングノートの中や終点から始まるノートを外します（[player 仕様 — 重複ノート](./player-spec.ja.md#重複ノート)）。
- **同じレーンの同じ時刻にある 2 つのノート。** LR2 の EXTRA MODE では、2 つのノートが同じレーンの同じ時刻に並ぶことがあります。押下は `chart.notes` で先にあるほうへ向かい、リプレイにはプレイで判定した順に記録します。`#CONDITIONAL` ブロックを持つ譜面のプレイでは、ロングノートを通常ノートより先に判定し、その順に記録します。
- **レーンモード。** 5・7・10・14 KEY のどれにするかを決めるとき、地雷と不可視ノートも数えます（[BMS 仕様](./bms-spec.ja.md)）。プレイしたときのモードは `chart.laneMode` に入っていて、再判定はそのモードで行います。
- **BEST CLEAR と SELECT TO UNDER のコース。** オートシフトの対象のゲージを、それぞれの値のまま次のステージに持ち越します。NONSTOP のプレイから切り出したステージの `carryIn` も同じです。
- **NONSTOP のプレイから切り出したステージ。** ゲージの増減量は、プレイ全体のノーツ数（`play.course.gaugeNotes`）から決まります。

KaleidBeat の `#CONDITIONAL` ブロックを持つ譜面のプレイには、次の規則が加わります。

- **ノート数と TOTAL。** `#DEFAULT` の枝だけを数えます。`plugout` で AUTO SCRATCH を使う実際のプレイでも、ノート数から除くのは `#DEFAULT` の枝のスクラッチだけです。
- **フルコンボ。** 判定するノートがすべて GOOD 以上ならフルコンボです。
- **BP と LR2 のコースのクリア判定。** 未判定のノートを、採った枝のノート数（`playedNoteCount`）から求めます。
- **スコア。** 長い枝で GOOD 以上の数がノート数を超えたとき、LR2 のマネースコアは 200000 で止まります。
- **2 人プレイ。** 各プレイヤーが自分の値で枝を採り、`RATE` も自分の側のノート数から求めます。再判定では、プレイヤーごとに記録した枝を使います。
- **ブロックの直前の押鍵。** 空 POOR は、押した時点で、そのときレーンにあるノーツを基準に判定します。再判定は、押した時点で先にあったノーツを `undecided` と `movedAtUs` から読み取ります。`undecided.noteTimeUs`、または `undecided.noteTimesUs` にあるそのレーンの時刻より手前に記録したノーツは、ブロックの位置で初めてレーンに入ったものです。
- **ブロックを待った押鍵。** 待っている間にほかのレーンで確定した判定のあとに判定します。ブロックは、自分の分岐にないノーツを左右することもあります。レーンの同じ位置に別のブロックが置いたノーツと、ブロックのロングノート用オブジェクトで組み合わせが変わるノーツです。どのブロックかは、採った分岐が何も変えなかったときも、ノーツの `decidingBlock` に記録します。ブロックが動かしたノーツは、動かしたブロックの印が付くので、こちらにも記録します。待った ANY KEY の押鍵のレーンは、向かう先のレーンのノーツや地雷を待った場合も、分岐が決まってから選びます。ANY KEY、`STRICTMINE`、LR2 の BAD が次のノーツに続く判定では、ブロックが動かしたり外したりしたノーツを、押した時点の位置で扱います（`arrangedNotes`）。
- **ブロックの外のノーツ。** 分岐がブロックの外のノーツを置き換えたときと、ブロックの外で始まったロングノートを終わらせたときは、実際にプレイ中だったノーツを記録します。ノーツの `conditional` は、そのノーツをプレイに入れたブロックか、最終的に外したブロックを指します。そのノーツを分岐に持つブロックとは限りません。ブロックは位置の順に記録します。

## 譜面の実効表示オプション

省略可能な `chart.chartOptions` は、元のプレイで受理した実効表示プログラムを記録します。形は `{ version: 0, initial: { hiSpeed? }, cues: [{ timeUs, state: { hiSpeed? } }] }` です。各命令は完全な譜面側の状態であり、空の状態は強制速度を解除して保存されたユーザーの view へ戻します。時刻は非負の安全な整数マイクロ秒で、非減少順です。HI-SPEED は 0.25–100 の有限数とし、未知のバージョンや状態フィールドを拒否します。ほかに省略可能な状態フィールド `hidden`・`changeHS`・`crazySize`・`crazyWave` があります。値はそれぞれ [ADR 0032](./adr/0032-chart-authored-visual-families.ja.md) に挙げた ID です（例：`{ hidden: 'SUDDEN', changeHS: 'ACCEL' }`）。`hidden` は `M-SUDDEN` も、`crazyWave` は `YWAVE`・`YWAVE2`・`XYWAVE`・`XYWAVE2`・`3DWAVE`・`3DWAVE2` も取ります。フィールド `crazyColor`・`crazySpin`・`crazyClone`・`crazyLine`・`crazyJudge`・`crazyDark`・`crazyReverse` は CRAZY の残りのオプションを（[ADR 0036](./adr/0036-chart-authored-skin-level-options.ja.md)）、`bgaMode`（`0`・`1`・`2`）は BGAMODE を持ちます。M-SUDDEN の間にプレイヤーが動かした SUDDEN+ カバーの高さは、ほかのカバーの変更と同じく `play.view` に記録します。

省略可能な `chart.chartPlayOptions` は、プレイで使った譜面指定のゲームプレイオプションを記録します。形は `{ version: 0, options: { random?, judge?, hellJudge?, addMine?, notes?, strictMine?, baseSpeed? } }` で、`random` は `MIRROR`・`RANDOM`・`RANDOM+`・`ALL`・`ALL+`、`judge` は `GOOD2BAD` か `GREAT2BAD`、`notes` は `DOUBLE`・`COPY`・`DBLCOPY` です。`strictMine` は、KaleidBeat の `#OPTION STRICTMINE` を宣言した譜面で `true` になります。このときシミュレーションは、どの ruleset でも地雷のキー押下による起爆を行い、ポーションにも適用します。`baseSpeed`（1.2・1.5・2）は、譜面が指定する標準の再生速度です。`judge`・`hellJudge`・`addMine`・`notes` は nanasigroove 1.552 と同じ動作で読みます。プログラムは効いたものだけを持ちます。コースのステージは NOTES COPY を外すため、プログラムに `notes` はありません（DBLCOPY なら `DOUBLE`）。写した譜面の `chart.laneMode` はダブルプレイのモードで、再生は記録した `notes` でノーツを再び変換します（[ADR 0035](./adr/0035-chart-authored-notes-options.ja.md)）。配置と地雷の結果はすでに `chart.notes` にあります。シミュレーションは記録した判定変更を適用し、ソースを再コンパイルしません。このフィールドのないリプレイは、これらのオプションなしでプレイしたものです。未知のバージョン・フィールド・値は拒否します。[ADR 0033](./adr/0033-chart-authored-gameplay-options.ja.md)を参照してください。

判定される FREE ZONE（KaleidBeat の `SF`〜`SI` のオブジェクト）は、`chart.notes` に、列（`17` / `27`）の `freezone` ノーツとして `zone: true` を付けて記録します。範囲は `timeUs` から `endTimeUs` までです。内側のノーツは、`zoneInner: true` を付けた `normal` ノーツとして記録します。DP FLIP で動いたゾーンは、ほかの動いたノートと同じく `sourceChannel` を持ちます。どのシミュレーションも、ゾーンを列の隣のスクラッチレーン（`16` / `26`）の 1 ノーツとして判定し、そのレーンでゾーンの時間内に記録された内側のノーツをゾーンに入れます。2 つのゾーンに入るノーツは、先に始まるゾーンのものです。`countReplayNotes` と各ルールセットのノーツ数は、ゾーンを 1 つと数え、内側のノーツを数えません。`zone` は、終点を持つ `17` / `27` の `freezone` ノーツ以外では拒否し、`zoneInner` は `normal` ノーツ以外では拒否します。どのゾーンにも入らない `zoneInner` のノーツは、ふつうのノーツとして判定します。`zone` のない `freezone` ノーツは、これまでどおり判定しません。ルールは [KaleidBeat の拡張の FREE ZONE](./research/kaleidbeat-extensions.ja.md#free-zone) にあります。

ペダル譜面のプレイは `chart.laneMode` に `FOOTPEDAL` を記録します。プレイの指紋には `footPedalChannel`（`17` または `26`）を含め、ペダルを示すパス自体は含めません。KaleidBeat 1.0.4 互換設定で 26 を 2P 側のスクラッチとして扱う場合、指紋にペダルの指定は入りません。再生時は記録済みのレーンモードを使います。

KaleidBeat の `#CONDITIONAL` ブロックを持つ譜面を全分岐付きでプレイしたときは、親ブロックを子より先に `chart.conditionalBlocks` に記録します。各ブロックは `timeUs`（ブロックの時刻）、`defaultBranch`（`#DEFAULT` の分岐の番号。なければ分岐の総数）、`branch`（プレイが採った分岐。ブロックを評価する前にプレイが終わったときは省きます）を持ちます。親が別の分岐を採った子ブロックには、その選択の時刻と、空の分岐を表す `branch`（分岐の総数）を記録します。分岐のノーツには `conditional: { block, branch }` を付けます。`block` が `chart.conditionalBlocks` にない番号のときは拒否します。ブロックより前に始まるロングノートと FREE ZONE の終点を、採った分岐がテンポや自分の終点オブジェクトで動かしたときは、実際にプレイした終点を表す `playedEndTimeUs` も付けます。このとき `endTimeUs` は `#DEFAULT` の分岐を採った譜面での終点のままで、譜面の検証はこちらを照らし合わせます。どのシミュレーションもリプレイの表示も、ノーツを `playedEndTimeUs` で終えます。`playedEndTimeUs` が `timeUs` と等しいロングノートは、分岐によって終点が始点かそれより前に来たため、プレイでは単ノーツとして判定したものです。ブロックより前に判定が確定したロングノートには、途中で離した場合も終点まで押した場合も付けず、判定した時点の終点を保ちます。ブロックより前に終点を過ぎたロングノートにも、判定したか見逃したかにかかわらず付けません。`endTimeUs` のないノーツにこのフィールドがあるときと、値が `timeUs` より前のときは拒否します。譜面の検証は、`endTimeUs` 以前のブロックで `#DEFAULT` 以外の分岐を採ったときだけ、`endTimeUs` と違う値を認めます。分岐がブロックの外のノーツを置き換えたときは、元のノーツを `#DEFAULT` の分岐のノーツとして、代わりのノーツを採った分岐のノーツとして記録します。どのシミュレーションも、印のないノーツ、ブロックの時刻より前の `#DEFAULT` のノーツ、その時刻以降は、レーンのプレイヤーがそのブロックで採った分岐（記録がなければ `#DEFAULT`）のノーツを判定し、ほかは判定しません。`countReplayNotes` は `#DEFAULT` の分岐を採った譜面で数え、譜面の検証はそのノーツをプレイドキュメントと照らし合わせます。ドキュメントはほかの分岐を持たないので、どちらかのプレイヤーが `#DEFAULT` 以外の分岐を採ったプレイは、残りがすべて一致しても `unchecked`（`conditional`）とします。`chart.judgeRank.timeline` には、プレイが採った分岐（2 人プレイでは 1P の分岐）の `#EXRANKxx` の変更を、プレイした時刻で記録します。譜面の検証は、`#DEFAULT` 以外の分岐を採った最初のブロックより前の変更を照らし合わせます。`chart.conditionalLamp` は条件が読む `LAMP`、つまりプレイ開始時のプレイヤーのベスト記録のクリアランプで、`CLEAR_LAMPS` での名前（`"HARD"` など）を記録します。別のルールセットで判定し直すときも、記録した分岐を使います。ルールは [KaleidBeat の拡張の `#CONDITIONAL`](./research/kaleidbeat-extensions.ja.md#conditional) にあります。

分岐のテンポが `#DEFAULT` の譜面のノーツを動かしたときは、動く前と後の両方の位置で記録し、最初に `#DEFAULT` 以外を採ったブロックの印と `clock: true` を付けます。どちらをプレイしたかは、そのブロックで採った分岐で決まります。ノーツの `movedAtUs` は、そのノーツを最後に動かしたブロックの時刻です。これより前の押鍵には、ノーツが別の位置に見えていました。`movedFrom` は、ブロックが動かす前や、動かしたあとで別のブロックが消す前に、ノーツや地雷があった位置を古い順に並べたものです。`timeUs` がその位置、`untilUs` がそのブロックの時刻です。ブロックより前の押鍵が届くのは譜面の時間で 1 秒先までなので、ブロックから 1 秒以内にある最後の位置までを記録し、届かない位置が続くときはその最後の 1 つだけを残します。2 回以上動いたノーツは、最初の位置を必ず記録します。そこをいつ離れたかが `movedAtUs` からは分からないためです。その押鍵は、そこにある地雷に取られたり、ノーツに空 POOR を付けたり、ブロックがまだ決めていないノーツを待ったりすることがあります。beatoraja の 9 KEY では 1 つのノーツに付くミスは 1 回までなので、再判定は、動く前の位置で付いたミスを、最後の位置にあるノーツのミスとして数えます。ノーツの `absence` は、あるブロックが `fromUs` でそのノーツを消し、後のブロックが `untilUs` で戻したことを表します。たとえば、最初のブロックがそのノーツに重なるロングノートを始め、次のブロックがその終点を消したときです。ブロックが動かしたノーツでは、後のブロックが戻せたのに戻さなかったときにも付けます。この間の押鍵は、そこにノーツを見つけられませんでした。元のレーン・時刻・印がどれも同じノーツが複数あるときは、印の中の `alternate` で区別します。値は正の整数で、最初の 1 つには付けません。どれをプレイしたかは複数のブロックで採った分岐の組み合わせで決まり、レーンのオプションがこれらを別々のレーンに置くこともあります。再生はこの番号でノーツを対応させ、番号のないリプレイでは並び順で対応させます。ノーツの `decidingBlock` は、そのノーツをプレイするかどうかを左右しえた最後のブロックの番号です。印のブロックと違うときと、印のないノーツに付けます。そうしたブロックの分岐には、同じ位置に別のノーツを置くものや、レーンのロングノート用オブジェクトの組み合わせを変えるものがあります。再判定では、このブロックより前の押鍵は、そのノーツがどうなるか決まるまで待ちます。このフィールドがないときは、印のブロックを最後とみなします。次のブロックまで譜面の時間で 1 秒以内の `down` には `undecided` を付け、採った分岐のノーツからは分からなくなる情報を残します。`waited: true` は、押鍵の判定がブロックを待ったことを表します。`noteTimeUs` は、押したレーンで先にあった最初のノーツの時刻で、判定済みのノーツも含みます。空 POOR はこの時刻を基準に判定します。皿がスクラッチと隣の FREE ZONE の両方を受け持つように、1 つのキーが複数のレーンを受け持つときは、代わりに `noteTimesUs` を記録します。レーンごとの時刻を持つオブジェクトで、先にノーツのないレーンは含めません。その最初のノーツを前の押鍵がすでに判定していて、次の未判定のノーツが 1 秒以内にあるときは、そのノーツの時刻をレーンごとに `unjudgedTimesUs` へ記録します。LR2 の空 POOR は、この未判定のノーツを基準に判定するためです。`up` に `undecided` があるときは拒否します。ブロックのない譜面では、再判定は `undecided` を無視します。

分岐は、LR2 の負の BPM による反転を起こすことも、消すことも、テンポで動かすこともあります。`chart.reversalTimeUs` は、最後のブロックを過ぎた後の反転の時刻です。反転を変えたブロックには、それまでの反転を `previousReversal` に記録します。値は `timeUs` を持つオブジェクトで、それまで反転がなかったときは空のオブジェクトです。再判定は、ブロックより前の入力にはこちらを使います。そのため、押鍵は、ブロックによって初めて反転より後ろになる地雷にも届きます。beatoraja の LN を早く離したときは、終点まで判定を待ちます。このフィールドがないときは、すべての入力に `chart.reversalTimeUs` を使います。譜面の検証は、`chart.reversalTimeUs` と同じように、このフィールドもドキュメントと照らし合わせます。ただし、採った分岐の中にあるブロックは、ドキュメントに対応する経路がないので照らし合わせません。

2 人プレイでは各プレイヤーが自分の分岐を採ります。`branch` と `timeUs` には 1P の値を、`secondPlayer: { branch, timeUs }` には 2P の値を記録します。2P がブロックに達する前にプレイが終わったときは、`secondPlayer` の `branch` を省きます。`secondPlayer` の `timeUs` は、子ブロックが 2P でだけ閉じたときのように、1P と違う場合だけ記録します。ノーツがどちらのプレイヤーのものかは、レーン（`1x` / `2x`）で決まります。2 人は 1P の時計を共有するので、`clock: true` の付いた 2P のノーツをどちらの位置でプレイしたかも、1P の分岐で決まります。

分岐によって負の BPM に到達する譜面では、プレイの指紋に `conditionalReversals` を追加します。各経路の分岐番号、判定時刻、反転時刻（反転なしは `null`）を記録し、リプレイと照合します。閉じた子ブロックの時刻は、それを閉じた選択の時刻です。表は最大 64 ブロック、256 経路で、経路の数に譜面の BPM・STOP のオブジェクトと小節長の合計を掛けた数が 100,000 までです。どれかを超える譜面、`#DEFAULT` の分岐がないブロックのある譜面、制御構文の中に乱数の抽選やヘッダ行がある譜面では表全体を省き、別の分岐にある反転は照合しません。

分岐前に判定したノートはタグを外して記録し、選択先の同じレーン・同じ拍のノートは省きます。保持中のロングノートは元の終端を使います。分岐で時刻が変わる共通ノートは分岐ごとの時刻とタグを記録します。後続の分岐時刻が変わる場合は実際の時刻を記録します。共通ノートの変更前後の時刻は、最初に既定以外を選んだブロックの分岐として記録します。

採った分岐がノーツを動かしたり、差し替えたり、外したりしたときは、プレイが最初にノーツをどう配置したかを `chart.arrangedNotes` にも記録します。形は `chart.notes` との差で、`removed` には最初の配置になかったノーツの番号、`added` には代わりにあったノーツが入ります。リプレイの再生とリトライは、準備し直した譜面をこのノーツと照らし合わせて（`resolveReplayArrangedNotes`）レーン配置を復元します。再判定は、ブロックより前の押鍵から見たノーツの位置をこの配置から読み取りますが、`added` のノーツは判定しません。このフィールドがないリプレイの配置は `chart.notes` のとおりです。

省略可能な `play.playerChartPlayOptions` は、それらのオプションのうち、譜面の `#OPTION` ではなくプレイヤーが選んだものを示します。形は `{ judge?, hellJudge?, notes? }` で、`judge` は `GOOD2BAD` か `GREAT2BAD`、`hellJudge` は `true`、`notes` は `DOUBLE`・`COPY`・`DBLCOPY` です。どれも `chart.chartPlayOptions` の値と同じでなければなりません。ここにプレイヤーの COPY か DBLCOPY があると、そのプレイは `no-save` になります（[play-options.ja.md](./play-options.ja.md)、[#1243](https://github.com/nulltask/be-music/issues/1243)）。

ホストは再生時に `PlayerOptions.chartOptionProgram` として渡します。ブラウザ版は、このフィールドのないリプレイに空のプログラムを渡すので、譜面ファイルのオプションは動きません。既存の実効プロファイルへソース宣言を再解釈して追加しません。`play.options`・`play.view` とその変更には元のユーザー速度を保持し、強制表示は譜面プロファイルで再現します。譜面の値を永続的なユーザー設定へ書き込まず、解除時に正確なユーザー view を復元できます。シミュレーションは表示操作を無視し、スコア・入力 replay・fingerprint・記録可否は変えません。[ADR 0026](./adr/0026-chart-authored-display-options.ja.md)を参照してください。NONSTOP は合成した実効プログラムを記録します。切り出したステージの記録には所有する範囲だけを残し、ステージ offset を引きます。FIT を二重に適用せず、遊んだ先頭の状態を復元し、有限のステージ終了で解除します。切り詰めた未プレイの前方区間には、未観測の強制状態を作りません。

譜面指定の HDX LONGMODE は `chartOptions` ではなく、記録する譜面・ノートのモードに解決します。記録されたモード1も、新たに対応した元譜面の宣言より優先します。NONSTOP コースは、内部 bmson のノート別種別で BMS の CN・HCN を保持します。ステージが指定した LN のモードも、同じ種別か、BMS として結合した譜面の `prepared.lnMode`（[json-spec.ja.md](./json-spec.ja.md#準備した値)）で保持します。リプレイには、各ノートを演奏したモードを記録します。[ADR 0027](./adr/0027-hdx-long-note-modes.ja.md) と [ADR 0063](./adr/0063-long-note-kinds.ja.md#nonstop-コース) を参照してください。

CHART HEADER（AUTO）は AUTO 自体ではなく、実効 COUPLE・TWO-PLAYER・OFF として記録します。記録されたモードが未指定なら引き続き OFF です。二人用録画の `simulateReplay` は既定で1Pを計算し、`player: 2` で2Pとそのゲージを選びます。二人用録画は一人用オンライン送信の対象外（`two-player`）とし、二人分のローカル結果と共通 replay は保持します。[ADR 0028](./adr/0028-player-header-selection.ja.md) を参照してください。

## 先頭の空の小節

`play.openingMeasureUs` は、譜面の 0 秒よりどれだけ前にプレイを始めたかを表します。先頭にノートがある譜面の前に置いた空の小節の長さです（[0 小節目のノート](./play-options-modifiers.ja.md#0-小節目のノート)）。単位は譜面時刻の µs です。リプレイの時刻はすべて元の譜面の時刻なので、負の値になるのは空の小節の中のものだけです。該当するのは、キー入力、オプション・表示・テンポの変更、LR2 の ADD MINES がそこに置いた地雷です。譜面の先頭から始めたプレイにはフィールドがありません。正の数でない値は拒否します。

再生とリトライは、現在の設定にかかわらずこのフィールドの位置から始めます。再判定、譜面の照合、ゴースト、フィンガープリントにこの値は要りません。NONSTOP コースでは、コース全体と最初のステージのリプレイがフィールドを持ち、以降のステージのリプレイは持ちません。

## bmson TOTAL 0 の任意設定

プレイごとの `bmsonTotalMode` は既定で `beatoraja` です。`spec` は、正規化後の百分率 TOTAL が 0 のときだけ、正の回復を止めます。ブラウザ版は Play options の **bmson TOTAL 0**、端末版は `--bmson-total-mode spec` で選びます。判定に使うのは型付きのリプレイフィールドで、省略されていれば、再生する側の設定に関係なく互換モードとして扱います。影響を受けた手動プレイとコースも保存と再シミュレーションの対象ですが、`unranked: 'bmson-total'` が付き、通常のベスト記録とランキングは更新しません。TOTAL が正の譜面で `spec` を選んだプレイは、引き続きほかの記録と比べられます。ダメージ、開始 HP、コースの引き継ぎ、譜面のフィンガープリントは変わりません。[ADR 0030](./adr/0030-bmson-zero-total.ja.md) を参照してください。
