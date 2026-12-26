[English version](./beatoraja-skin.md)

# beatoraja skin 実装メモ

`@be-music/skin-beatoraja` は beatoraja の JSON・Lua スキンを、描画方式に依存しないデータに変換します。ブラウザー版の `@be-music/player-browser` は PixiJS で描画します。端末版は beatoraja スキンを読み込みません。

## 対象範囲

- `@be-music/skin-beatoraja` は play、select、decide、result、course-result scene の `*.json` / `*.luaskin` entry を読み込みます。
- dropped folder や in-memory file map から theme asset を解決します。entry script の directory に対して path を normalize し、`*` wildcard (`play/background/*.png` 等) と case-insensitive lookup に対応します。
- beatoraja の Lua 2-phase 評価契約を honor します。entry を `skin_config = nil` で 1 度評価し header (`property[]`、`filepath[]`、custom `offset[]` schema) を取得、次に user の選択を inject して `main()` 経由で完全な skin table を得ます。
- package は plain TypeScript object のみを返します。PixiJS object、WebAudio node、browser DOM UI は作成しません。

## Skin formats

beatoraja theme は 2 種類の interchangeable な entry format を持ちます。

| 拡張子                     | format                                          | discovery                      |
| -------------------------- | ----------------------------------------------- | ------------------------------ |
| `*.json`                   | static JSON skin tree (trailing comma 含む)     | `JSON.parse` で eager に parse |
| `*.luaskin` + 兄弟 `*.lua` | `require()` で兄弟 module を読む Lua 5.3 script | Fengari で評価 (下記参照)      |

どちらも `BeatorajaSkin` (full) / `BeatorajaSkinHeader` (selector UI summary) と一致する value を返します。

## Skin type

各 skin の `type` 数値 field は beatoraja 本家の `SkinType` enum に対応します。
package は `BEATORAJA_SKIN_TYPE` 定数と `playVariantForSkinType` / `sceneForSkinType` helper を export します。

| code | label                | scene                            |
| ---- | -------------------- | -------------------------------- |
| 0    | `PLAY_7KEYS`         | play (`'7'`)                     |
| 1    | `PLAY_5KEYS`         | play (`'5'`)                     |
| 2    | `PLAY_14KEYS`        | play (`'14'`)                    |
| 3    | `PLAY_10KEYS`        | play (`'10'`)                    |
| 4    | `PLAY_9KEYS`         | play (`'9'`)                     |
| 5    | `MUSIC_SELECT`       | select                           |
| 6    | `DECIDE`             | decide                           |
| 7    | `RESULT`             | result                           |
| 8    | `KEY_CONFIG`         | other                            |
| 9    | `SKIN_SELECT`        | other                            |
| 10   | `SOUND_SET`          | other                            |
| 11   | `THEME`              | other                            |
| 12   | `PLAY_7KEYS_BATTLE`  | play (unsupported battle layout) |
| 13   | `PLAY_5KEYS_BATTLE`  | play (unsupported battle layout) |
| 14   | `PLAY_9KEYS_BATTLE`  | play (unsupported battle layout) |
| 15   | `COURSE_RESULT`      | course-result                    |
| 16   | `PLAY_24KEYS`        | play (`'24'`)                    |
| 17   | `PLAY_24KEYS_DOUBLE` | play (`'24d'`)                   |
| 18   | `PLAY_24KEYS_BATTLE` | play (unsupported battle layout) |

## Lua sandbox

`evaluateBeatorajaLuaSkin()` は Fengari の上に手作りした sandbox で entry script を実行します。
default theme が使う `base` / `table` / `string` / `math` を expose し、`utf8` も開いたままにします。`package` / `io` / `os` / `debug` は除外します。
`coroutine` も除外します。`loadfile` / `load` / `loadstring` / `collectgarbage` は nil 化し、`dofile` は theme bundle 内のファイルだけを解決する実装（例: `dofile(skin_config.get_path("Play/lua/sp/info.lua"))`）に置き換えて、悪意ある skin が theme 外に到達できないようにします。

`require()` は事前登録した module source registry の上に再実装しています。
host は entry script の directory とその sub-directory、および 1 階層上 (beatoraja theme は `play_parts.lua` を共通化していることがあります) の `.lua` を全て登録します。
module は cache されるので、後続の `require()` は同じ table を返します。
beatoraja の `timer_util` / `event_util` helper module は組み込みで用意しており、theme に同梱しなくても `require()` できます。

`os.clock()` は host が渡す scene の経過時間を秒単位で返します。これにより、WMII_FHD のレーザーやキー発光など、遅延付き Lua draw 条件が描画とともに進みます。標準ライブラリを除外した後、限定的な `os` / `io` の代替を用意します。プロセスの操作は何も実行しません（`os.execute` と `os.getenv` は nil を返します）。

beatoraja は `io.open` でスキンに実際のファイルを渡します [V]（[SkinLuaAccessor](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/lua/SkinLuaAccessor.java#L318-L370)）。Be-Music には渡せるファイルシステムがないため、プラットフォーム上の方針として、`io` は 1 つの Lua ランタイム（1 つのスキンのシーンを 1 回評価する間）だけメモリに置くファイルを扱います（[`lua-io.ts`](../packages/skin-beatoraja/src/lua-io.ts)）。

- ファイルは、スキンが書き込んだ時点で存在し、書き込んだ内容をそのまま読み戻せます。`os.remove` と `os.rename` も同じファイルを扱います。
- スキンが書いていないファイルを読み取りで開くと、Lua の仕様どおり失敗します（`nil`、メッセージ、エラー番号 2）。`io.lines` はエラーを送出します。スキン自身の存在確認や `pcall` の分岐は、ファイルがないことを正しく検出できます。`close` 後のハンドルや、開いたモードに合わない操作も失敗を返します。
- 何も保存せず、実際のファイルも読みません。スキンが持つ履歴やローテーションの一覧は、シーンごとに空から始まります。`io.open` の結果を確認せずに書き込むスキン（ModernChic のリザルト画面など）もそのまま動きます。
- `luajava` は空の代替のままです。`bindClass` と `new` は空のテーブルを返すため、そのメソッド呼び出しは Lua のエラーになり、スキンは `pcall` で捕捉できます。

ブラウザの `main_state.event_index(id)` は `image.ref` と同じ画像番号の解決処理を使います（[レーンの判定値](#レーンの判定値)も同じです）。MODE/SORT と LNMODE はゼロ始まり、HS-FIX と CLEAR は beatoraja の番号順です。`main_state.set_timer(id, start)` はカスタムアニメーション用タイマー 10000–19999 だけを書き換え、開始時刻はマイクロ秒です。`main_state.timer_off_value` で停止します。Lua と数値指定の描画先タイマーには同じフレームで反映します。不正な書き込みは false を返し、保護されたエンジン・シーン用タイマーは変更しません。カスタムタイマーの状態は1つのスキンインスタンスだけに属します。

JSON／Lua スキンのリザルト用タイマー 150–152 は画面表示時に開始します。プレイスキンにはスコアの条件 348–352、判定エンジンに従う HCN の active/damage、POMYU キャラクターのタイマーを渡します。`PlaySceneOptions.scoreTargets` で `bestEXScore` と `targetEXScore` を指定でき、省略時はゼロです。プレイヤーは譜面の記録を自己ベストとして渡します。beatoraja の通常の終了処理は最終ノート・イベントから譜面時間で5秒待ち、MUSIC_END（908）を通知した後に `finishmargin` を待ってフェードします。既存のエンジンループで判定するので、一時停止・速度変更・シークに追従します。譜面の `#CHARFILE` のキャラクターは、スキンの 2P 側の `pmchara[]` のキャラクターを差し替えます。`.chp` のモーションは POMYU のタイマーで動き、その長さはファイルから決まります。type 1–5 では背景・名前・顔・アイコンの画像を描きます。スキン自身のキャラクターパックの描画は静止スプライトのままです。[歴史的なコマンド](./research/historical-bms-commands.ja.md#後続対応)を参照してください。

ビットマップフォントの各ページには共通のブラウザー画像デコーダーを使用し、ブラウザーが直接扱えない TGA シートも読み込みます。

2-phase 契約:

```lua
local t = require("play24main")
if skin_config then
  return t.main()
else
  return t.header
end
```

第 1 phase は `skinConfig: undefined`、第 2 phase は populated な `BeatorajaLuaSkinConfig` を渡します（`loadBeatorajaSkin()` は `BeatorajaSkinConfig` を受け取って渡します）。

## 条件 group

各 element list 内の `if`/`values`、`if`/`value` block は `flattenBeatorajaElements()` で flat な element stream に展開できます。
正規化 entry は active な `if` op-code を保持し、renderer は `isElementVisible()` で runtime に visibility を制御します。
負数 op は negation 扱い (op が active で**ない**ことを要求) です。

## Element normalization

package は読み込んだ skin tree を upstream に近い形で保持しつつ、renderer 向けには型付き normalizer を expose します。
normalizer は `src/elements/` 配下にあり、image、imageset、value、float-value、text、slider、note、judge、judge graph、gauge、gauge graph、BPM graph、timing visualizer、timing distribution graph、song list、custom event、direction（graph と slider element の `angle`）、destination、PM character、generic graph element を扱います。

destination normalization は keyframe、offset、op gate、interpolation data を renderer 非依存の object に変換します。
value / image helper は `divx` / `divy` cell math、frame の carry-forward、loop wrapping を解決するため、renderer は source JSON / Lua table を再解釈せずに現在 frame を sample できます。

## Asset 解決

`resolveBeatorajaPath()` は entry skin file からの相対 path を解決します。
`..` segment、slash の normalize、case-insensitive lookup を honor します。
Windows で作成された beatoraja theme では、skin file 内 path と実 file の casing が違うことが多いためです。

`expandBeatorajaWildcard()` は `source[]` / `filepath[]` で使われる `*` pattern を sort した match に展開します。
user の `filepath[]` 選択がある場合は、`bundleBeatorajaSources()` がそれ（`filepathOverrides`）を wildcard より優先します。
それ以外は sort した最初の match が決定論的に選ばれます。

## Theme discovery

`discoverBeatorajaTheme()` は file map を walk し、scene 別 entry を持つ `BeatorajaTheme` を生成します。
play skin は variant ごと (`'7' / '5' / '9' / '10' / '14' / '24' / '24d'`) に group 化します。
複数 entry が同じ slot を cover する場合は、JSON entry、`skin/default/`、辞書順の順で優先します。
個別 skin の error は `BeatorajaThemeDiscoveryWarning[]` に集約され、theme 全体の discovery を中断しません。

`pickBeatorajaPlaySkinVariant(playSkins, desired)` は chart を再生する skin の variant を選びます。chart 自身の variant、なければ fallback の list を順にたどって theme にある最初の variant です。
`pickBeatorajaPlaySkin` はその variant の entry を返し、Web プレイヤー も同じ list で選びます（`pickBeatorajaPlayableSkinVariant`）。
beatoraja 本体はプレイモードをまたいで fallback しません。モードごとに設定した skin か、そのモードに組み込まれた既定の skin を読みます。
モードをまたぐ唯一の流用は、LR2 の 7 KEY / 14 KEY skin を 5 KEY / 10 KEY にも出すことで、これに合わせて 5 KEY の list は 7 から、10 KEY の list は 14 から始まります。
ほかの list は、名前を言ってはいけないあのゲーム と POPN の chart では 名前を言ってはいけないあのゲーム と POPN の variant を鍵盤モードより先に、鍵盤モードの chart ではもう一方の鍵盤モードを先に試します。

## Scene mapping

`@be-music/skin-beatoraja/scene` は、`@be-music/player-scene-model` の skin family に依存しない scene model を beatoraja skin の表現に対応付けます。
どの op が点くか、各 number と text が何を読むか、どの timer が始まり止まるか、gauge、graph、live offset です（[ADR 0002](./adr/0002-scene-model-package.ja.md)）。
以前は `@be-music/player-browser` の renderer のそばにあった beatoraja の state 解決で、今は select、decide、play、result の family view が読みます（play の view は play bridge を通して読みます）。

```mermaid
flowchart LR
  subgraph models["@be-music/player-scene-model"]
    play["PlayState · engine frame"]
    result["PlayResult"]
    entry["LibraryEntry · 一覧の設定"]
    chart["LibraryChart · 読み込みの進み具合"]
    course["CourseView"]
  end
  subgraph mapping["@be-music/skin-beatoraja/scene"]
    playR["play の resolver"]
    resultR["result の resolver"]
    selectR["select の resolver"]
    decideR["decide の resolver"]
    courseR["course の id"]
  end
  ids["beatoraja の id<br/>op · number · text · timer<br/>gauge · graph · offset"]
  view["play / select / decide / result の view"]

  play --> playR
  result --> resultR
  entry --> selectR
  chart --> decideR
  course --> courseR
  playR --> ids
  resultR --> ids
  selectR --> ids
  decideR --> ids
  courseR --> ids
  ids --> view
```

mapping は純粋で決定的です。
clock を読まず、呼び出しの間に state を持ちません。chart time、wall clock、起動からの時間、frame rate は入力として受け取り、判定や frame が始める timer は data として返します。
いくつかの結果は入力 object ごとに保持します（note の内訳ごとの棒の値、library course ごとの course view、timing の list ごとの early / late 数）。同じ frame で再度問い合わせても同じ配列が返ります。
`pnpm run check` はこの subpath を runtime-neutral と決定性の lint rule で検査し、test は Lua VM と skin parser を読み込まないことを確かめます。

| 画面   | 読むもの                                                             | resolver                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Play   | play state、engine の最新 frame、chart の情報、clock                 | `resolveBeatorajaPlayNumber`（number の表）、`resolveBeatorajaPlayText`、`resolveBeatorajaPlayStartOps`、`resolveBeatorajaPlayScoreOps`、`resolveBeatorajaCoverOps`、`resolveBeatorajaJudgeEffect`、`resolveBeatorajaLaneTimers`、`resolveBeatorajaFrameTimers`、`resolveBeatorajaSeekTimers`、`resolveBeatorajaGaugeState`、graph・slider・judge graph・judge state の resolver、`writeBeatorajaPlayOffset` |
| Result | `PlayResult`、最終 gauge、chart の `#TOTAL` と note の種類           | `resolveBeatorajaResultNumber`、`resolveBeatorajaResultOps`、`resolveBeatorajaResultText`、result の gauge と graph の resolver                                                                                                                                                                                                                                                                              |
| Select | フォーカス中の `LibraryEntry` とその chart の情報、一覧の設定、clock | `resolveBeatorajaSelectBarOps`、`resolveBeatorajaSelectNumber`、`resolveBeatorajaSelectText`、`resolveBeatorajaSelectRefValue`、`resolveBeatorajaSelectGraphValue`、`resolveBeatorajaSelectSliderValue`                                                                                                                                                                                                      |
| Decide | これから遊ぶ `LibraryChart`、play の読み込みの進み具合               | `resolveBeatorajaDecideOps`、`resolveBeatorajaDecideNumber`、`resolveBeatorajaDecideGraphValue`                                                                                                                                                                                                                                                                                                              |
| Course | `LibraryCourse`（bar）か `CourseView`（進行中の course）             | `resolveBeatorajaCourseBarOps`、`resolveBeatorajaCourseStageOps`、`resolveBeatorajaCourseText`                                                                                                                                                                                                                                                                                                               |
| Sound  | theme の file map                                                    | `discoverBeatorajaSystemSoundPaths`、`discoverBeatorajaSelectBGMPath`、`pickBeatorajaThemeBGMPaths`                                                                                                                                                                                                                                                                                                          |

play と result の number の表は 1 つの score の表（`resolveBeatorajaScoreNumber`）を共有します。score とその rate、combo、判定数とその early / late の内訳、gauge、chart の TOTAL です。
play は hi-speed、lane cover、白数字と緑数字、playhead の BPM、時間、clock を加えます。
beatoraja と同じく、lane cover と LIFT の number（14 / 314）は、オンでもオフでもプレイヤーが設定した高さです。
効いている `#SCROLL` と `#SPEED`（play の scroll modifier を適用した後の値）に従うのは、これも beatoraja と同じく現在の白数字と緑数字（312 / 313）だけで、`#SCROLL` が 0 か負の間は 0 です。
派生の number（1312〜1327）はどちらにも従いません（[§2.10](./format-compat-bms.ja.md#210-scroll-と-speed)）。
312 / 313 は lane cover がオフの間はその分を引きませんが、派生の「lane cover on」（1312 / 1313 と、そこから 4 つおきの id）は、オフの間もプレイヤーが設定した lane cover の分を引きます。
Be-Music では、beatoraja と違って lane cover と LIFT が新しい設定まで滑らかに動きます。その途中の高さに従う number は 312 / 313 だけです。
result は timing の平均と標準偏差を加え、扱わない number はすべて 0 とします。
select は score の表を使いません。フォーカス中の chart の情報を読み、play の主な live な number（score、EX score、rate、combo、gauge、判定数）は 0 とし、残りは何も読みません。
decide は score の表を使いません。chart の `#PLAYLEVEL`、BPM の number には一覧の BPM、読み込みの進み具合（165）を読み、ほかの number はすべて 0 とします。
select と decide のメイン BPM（92）は play が表示するもの、つまり最も多くの判定ノートが置かれた BPM（`@be-music/chart-model` の `resolveChartMainBPM`）で、呼び出し側が `mainBPM` として渡します。
渡されなければヘッダーの BPM を読みます。

### Timer を data で返す

play の変化は、始める timer と止める timer を返します（`BeatorajaTimerChanges`）。
`start` はその場で（再）開始し、`startOnce` は play 中にまだ始まっていなければ開始し（失敗、各 side の note 終了、フルコンボ、gauge の満タン）、`stop` は止めて、それで gate された要素を隠します。
呼び出し側が自分の clock で stamp し、1 回だけの timer の集合を持ちます。beatoraja の play の view の bridge（`BeatorajaPlayBridge`）がそうします。

```mermaid
sequenceDiagram
  participant P as play view
  participant B as play bridge
  participant M as scene mapping
  participant V as skin view
  P->>B: 判定を含む frame
  B->>M: resolveBeatorajaJudgeEffect
  M-->>B: op、始める timer
  B->>B: op を点け timer を stamp
  B-->>V: op、timer の開始時刻、now
  V->>B: number / text / graph の ref
  B->>M: resolveBeatorajaPlayNumber など
  M-->>V: 値
```

### レーンの判定値

レーンごとに判定値があり、キービームとボムの画像を選びます。ref は 1P が 500-509、2P が 510-519 で、レーン 0 はスクラッチです（`VALUE_JUDGE_*`）。値と、値が変わるタイミングは beatoraja と同じです [V]（[`JudgeManager`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L671-L672)）。

| 値      | レーンで最後に起きたこと                                           |
| ------- | ------------------------------------------------------------------ |
| 0       | まだ何もない、または何も判定しなかった押下                         |
| 1       | PERFECT                                                            |
| 2 / 3   | GREAT の FAST / SLOW                                               |
| 4 / 5   | GOOD の FAST / SLOW                                                |
| 6 / 7   | BAD の FAST / SLOW                                                 |
| 8       | LN の始点（終点が判定されるまで）                                  |
| 10 / 11 | 空POOR（beatoraja の MISS）。範囲内で最も近いノートより早い / 遅い |
| -1      | なし（プレイのモードにないレーン）                                 |

- 値に時間の制限はなく、表にある別の出来事が起きるまで残ります。見逃し POOR と、ロングノートを押さえている間の押下では変わりません。
- ずれが 0 の判定と、タイミングのない判定（AUTO PLAY）は SLOW の値になります。CN と HCN は、押さえている間、始点の判定の値のままです。
- 値は `beatorajaLaneJudgeValue` と `initialBeatorajaLaneJudgeValues` が返します。Lua の `main_state.event_index` も同じ値を読みます。プレイ以外の画面では 0 です。

画像のリストは、どの ref でも beatoraja の [`SkinImage`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinImage.java#L127-L136) と同じ規則で選びます [V]（`imageListIndex`）。リストの長さ以上の値では画像 0 を表示し、負の値では要素を表示しません。そのため、デフォルトのキービーム `{ keybeam-w, keybeam-w-pg }` は PERFECT でだけ光り、空POOR では光りません。

`len` が 2 以上の `image[]` も画像のリストです。beatoraja の [`JsonSkinObjectLoader`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/json/JsonSkinObjectLoader.java#L49-L66) と同じように扱います [V]（`imageRefFrame`）。

- `divx` × `divy` のセルを、先頭から順に、同じ数ずつ `len` 個のグループに分けます。`ref` でグループを選び、そのグループのセルを `timer` と `cycle` でアニメーションさせます。たとえば 3 × 11 セルで `len` が 11 のクリアランプは、ランプに対応する行の 3 セルを順に表示します。
- 割り切れずに余ったセルは表示しません。`len` がセルの数より大きいとグループが空になるので、画像を描画しません（[`SkinSourceImage`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinSourceImage.java#L44-L47)）。
- `len` が 1 以下か、指定がなければ、`ref` は使わず、全部のセルをアニメーションさせます。
- `imageset[]` の中の画像も、全部のセルをアニメーションさせます。読むのは `imageset[]` 側の `ref` か `value` だけです（[L74-L91](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/json/JsonSkinObjectLoader.java#L74-L91)）。

beatoraja と違うのは次の点です。

- ノートを判定した押下と、続けて何も判定しなかった押下が同じ描画フレームに入ると、レーンの値は判定のほうになります。ビューはフレームごとに、押下を判定より先に処理するためです。
- beatoraja にはシークがありません。シークの後は全レーンが 0 に戻り、LN を押さえたままのレーンは 8 になります。
- LR2 の判定では、ロングノートを押さえている間の押下が空POOR になることがあります。beatoraja の判定はこの押下を無視します。空POOR になったレーンの値は、ロングノートの始点とのずれで 10 か 11 になります。
- beatoraja には HLN もフットペダルもありません。HLN は HCN として扱い、フットペダルのある譜面のレーンはスキンの配置に従います。
- 24 KEYS のレーン 10 以降の ref（1510-1699）は未対応で、0 を返します。
- `imageset[]` で画像が見つからない枠には、読み込めた最初の画像を表示します。beatoraja は何も表示しません。

### 判定プレートのタイミング表示

判定プレートは、そのプレートの最新の判定がどれだけ早かったか、遅かったかを 2 つの方法で表示します [V]。1 つは FAST / SLOW の op で、1P が 1242 / 1243、2P が 1262 / 1263、POPN 9 KEY の 3 枚目のプレートが 1362 / 1363 です。もう 1 つはタイミングの number（525、526、527）で、ミリ秒単位の整数です。早いと正になります。beatoraja は POOR も含めて判定のたびにずれを記録し（[`JudgeManager`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/JudgeManager.java#L688-L691)）、op（[`BooleanPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/BooleanPropertyFactory.java#L234-L248)）と number（[`IntegerPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/IntegerPropertyFactory.java#L909-L917)）の両方がそのずれを読みます。

| 最新の判定                     | op               | number                             |
| ------------------------------ | ---------------- | ---------------------------------- |
| PERFECT                        | どちらも点かない | ノートに対する押下のずれ           |
| GREAT、GOOD、BAD               | FAST か SLOW     | ノートに対する押下のずれ           |
| 見逃し POOR                    | SLOW             | ノートが過ぎてからの時間（負の値） |
| 空POOR                         | FAST か SLOW     | 最も近いノートに対する押下のずれ   |
| 上のどれかで、ずれが 1 ms 未満 | どちらも点かない | 0                                  |

- AUTO PLAY の PERFECT のずれは、beatoraja と同じく 0 ms です。
- 空POOR のずれを使うのは、この表示と[レーンの判定値](#レーンの判定値)だけです。Be-Music は空POOR を FAST にも SLOW にも数えず、タイミングのグラフと判定タイミングの自動調整にも使いません。
- `resolveBeatorajaJudgeEffect` が判定の `timing` を返し、bridge がプレートごとに保持します。

beatoraja と違うのは次の点です。

- 地雷では、プレートのタイミング表示は前のまま変わりません。beatoraja は地雷をどのプレートにも表示しません。
- beatoraja にはシークがありません。シークの後は op が消え、number は 0 になります。
- LR2 の判定で、ロングノートを押さえている間に空POOR になった押下は、[レーンの判定値](#レーンの判定値)と同じく、ロングノートの始点とのずれを表示します。

### 判定プレートの判定画像

`judge[]` の項目は、判定ごとの画像を PERFECT、GREAT、GOOD、BAD、POOR、MISS の順に持ちます。プレートは、そのプレートの最新の判定の画像を描きます [V]（[`SkinJudge`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/SkinJudge.java#L98-L113)）。

- 見逃し POOR では 5 番目（POOR）、空POOR では 6 番目（MISS）の画像を描きます。6 番目の画像がないスキンでは何も描きません。
- `expandBeatorajaJudgeDestinations` は、プレートの判定の op（241-246、261-266、361-363）で画像を出し分けます。POPN 9 KEY の 3 枚目のプレートの BAD、POOR、MISS には beatoraja の op がないので、Be-Music 独自の op（`BEATORAJA_OP.P3_JUDGE_BAD`、`P3_JUDGE_POOR`、`P3_JUDGE_MISS`）を使います。スキンからこの op を使うことは想定していません。

### 振る舞いの注記

- op 230-240 は 1P gauge の 10 % 刻みの範囲（240 は満タン）で、1240 は gauge がクリアできる間（0 より大きく border 以上）点きます。beatoraja の `GaugeDrawCondition` / `Gauge.isQualified` と LR2 の読み方です（#430）。
- number 101（`SCORE2`）は EX score です。beatoraja の `createScoreProperty` と LR2 の 101 の読み方です。100（`POINT`）は表示用の score です（#430）。
- rate は beatoraja の `ScoreDataProperty` のとおりです。play 中の 102 / 103 はそれまでに判定した note に対する EX score（最初の note の前は 100 %）、115 / 116 は全 note に対する EX score です。result はどちらも全 note に対して読みます。いずれも 1/100 % 未満を切り捨てます。
- `type` が 0 以上の `graph[]` は、0 から 1 の値を 1 つ示す棒グラフです。beatoraja の [`SkinGraph`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/SkinGraph.java#L86-L107) と同じです [V]。曲の進みに沿った線は、別の element（`gaugegraph[]` と `bpmgraph[]`）が描きます。次の 3 種類の値は [`FloatPropertyFactory`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/property/FloatPropertyFactory.java#L291-L302) に従います。
  - 110（`scorerate`）は、play と result で、全 note に対する EX score の rate です。note のない譜面の result では、115 / 116 が 100 % になるのと同じく、棒がいっぱいになります。
  - 115（`targetscorerate`）は、play で、ターゲットの最終的な EX score を全 note に対する rate にした値です。ターゲットがなければ 0 です。
  - 107（`level_hyper`）は、選曲画面でカーソルが HYPER の譜面にあるとき、鍵盤数によらず、そのレベルの 10 分の 1 です。ほかの bar とほかの画面では 0 です。レベルが 10 を超えると、棒は枠いっぱいで止まります。beatoraja では枠からはみ出します。
- 判定状態グラフ（`judgegraph[]` の type 1）は、判定がノートを消費したときに、そのノートを判定の欄に移します。空POOR はノートを消費しないので、グラフは変わりません。シークの後に作り直すグラフでも同じです。beatoraja の `SkinNoteDistributionGraph` は各ノートの状態を読み、`JudgeManager.updateMicro` は `JudgeProperty.judgeVanish` が true の判定でだけノートの状態を変えます。
- number 420 は engine の `emptyPoor`（beatoraja の MISS）を読み、426 は POOR + MISS、427 は BAD + POOR + MISS を読みます。LR2 の表示上の POOR に空 POOR が含まれる結果では `judgedPoor` を使います。early / late（421 / 422）は `MISS` の項目を、なければ POOR のものを読みます。play bridge は空の `MISS` の項目を渡すので、play 中のこれらの行は 0 です。
- result は max combo を combo（104）としても読みます。
- result の number 71・75・76（と同じ値の 171・174・177）は、終わったプレイの EX スコア・最大コンボ・BP です。beatoraja の `createScoreProperty`・`createMaxComboProperty`・`createMissCountProperty` が `AbstractResult.getNewScore()` を読むのと同じです。LR2 では自己ベストの値です。BP は `ScoreData.getMinbp()` で、BAD・POOR・空 POOR（beatoraja の MISS）に、途中で終わったプレイが判定しなかったノーツを足したものです（`BMSPlayer.createScoreData`）。プレイが自己ベストに残す BP と同じ値で、コースの result では到達しなかったステージのノーツも数えます（`courseRun.missCount`）。play は 71 でその時点の EX スコア、75 で最大コンボを読み、76 は 0 です。
- result は、プレイをそのプレイより前の自己ベストと比べます（`BeatorajaResultInput.previousBest`）。beatoraja の `AbstractResult.getOldScore()` と同じです。読むのは自己ベストの EX スコア（150・170）、最大コンボ（173）、BP（176）、クリアランプ（371。number と画像の `ref` の両方）と、プレイから自己ベストを引いた差（152 と 172、175、178）で、プレイのほうが悪ければ差は負になります。記録がなければ、EX スコアとランプは 0（NO PLAY）、152 と 172 はプレイの EX スコアそのもの、173・175・176・178 は何も描きません。最大コンボや BP を持たない記録でも、その number は何も描きません。183 / 184 とグラフの 112・113 は、全ノーツに対する自己ベストの EX スコアの rate で、記録がなければ 0 です。コースの result はコースの記録と、ステージの result はその譜面の記録と比べます。プレイヤーは、プレイが記録を更新する前に記録を読みます（`MusicResult` / `CourseResult.updateScoreDatabase`）。リプレイや AUTO のように記録を残さないプレイは、保存されている記録と比べます。
- 同じ記録が result の op も点けます。全ノーツに対する自己ベストの EX スコアのランク（320 AAA … 327 F のどれか 1 つ）と、プレイが自己ベストを上回ったか並んだかを示す op で、EX スコア（330 / 1330）、最大コンボ（331 / 1331）、BP（332 / 1332）、スコアの rate（335 / 1335）をそれぞれ別に比べます。335 と 1335 は beatoraja の `OPTION_UPDATE_SCORERANK` と `OPTION_DRAW_SCORERANK` ですが、比べるのはランクの文字ではなく rate（`getNowRate` と `getBestScoreRate`）なので、330 と 1330 に従います。beatoraja は初めてのプレイを空の `ScoreData`（EX スコアと最大コンボは 0、`minbp` は `Integer.MAX_VALUE`）と比べます。そのため、初めてのプレイでは 332 が必ず点き、330・331・335 も点きます（スコアや最大コンボが 0 なら 1330・1331・1335）。ランクは 0 の記録のランクである 327 です。ランプだけの記録のように、記録が持たない項目も同じように比べます。ノーツのない譜面では、ランクも 335・1335 も点きません。
- play と result の 72 は最大の EX スコア（ノーツ数 × 2）、155 / 156 は 115 / 116 と同じ、全ノーツに対する rate です。154 は 27 分の 1 刻みの次のランクまでの EX スコアで、AAA 以上では最大の EX スコアまでの差です（`beatorajaNextRankDistance`）。`ScoreDataProperty.getNextRank` と同じく、全ノーツに対する rate でランクを選び、差はそれまでに判定したノーツに対して求めます。beatoraja は `float` で計算し、Be-Music も同じ丸め方をするので、正確な値より 1 大きくなる場合が少しあります。
- play 中の 1P のランクの op（200-207）とその「now」の値（340-347）は、それまでに判定した note に対する EX score のランクです。最初の note の前は 100 % なので、play は AAA から始まります。beatoraja の `createNowRank` が `ScoreDataProperty.nowrate` を読むとおりで、note のない譜面ではどれも点きません（#430）。
- 汎用のランクの op（220-227）は、全 note に対する EX score が届いたランクをすべて点けます（`beatorajaGenericRankOps`）。beatoraja の `BooleanPropertyFactory` が `ScoreDataProperty.qualifyRank`（`rate >= border / 27`）を読むとおりで、AAA なら 8 つすべて、どの score でも F が点き、note のない譜面ではどれも点きません。`computeGenericRankOp` はそのうち最も高いランクを 1 つ返します。
- リプレイスロット（[replay.ja.md](./replay-browser.ja.md#リプレイスロット)）：選曲画面では op 196 / 197（スロット 1 が空 / リプレイあり）、1196 / 1197、1199 / 1200、1202 / 1203（スロット 2-4）がカーソルの下のバーに従い、1205-1208 が選んだスロットを示し、リプレイボタン（19、316-318）がそのスロットを再生します。リザルト画面では各スロットが none・exists・saved の op（196-198、1196-1204）のどれかを点け、リプレイボタンがそのスロットに保存します（`resolveBeatorajaSelectReplayOps`、`resolveBeatorajaResultReplayOps`、`beatorajaReplayButtonSlot`）。beatoraja の `createReplayProperty` と `getReplayEventConsumer` と同じです。リザルトのスキンのボタンをタップすると、そのボタンだけが働き、画面は先へ進みません。
- テーマの `resultclose` と `course_close`（`pickBeatorajaThemeBGMPaths` の `resultClose` / `courseClose`）は、リザルトとコースのリザルトを閉じる音です。beatoraja にはリプレイを保存したときの音はありません。
- beatoraja にとって別の意味を持つ LR2 の番号がいくつかあります（`IntegerPropertyFactory`、`BooleanPropertyFactory`、`StringPropertyFactory`）。number 92 はメイン BPM（LR2 ではインターネットランキングの順位）、op 400 は CONSTANT のオプション（LR2 ではキーコンフィグのページ）です。beatoraja には number 38-41・93-94、text 17-29、op 34 がないので、何も読みません（result と decide の画面では 0）（#430）。
- op 400（CONSTANT）は、プレイヤーが[表示用 CONSTANT](./play-options.ja.md#表示用-constant)をオンにしている間、選曲画面とプレイ画面で点きます（`resolveBeatorajaConstantOps`）。beatoraja の `BooleanPropertyFactory` がプレイヤーのプレイ設定を読むとおり、`NO_SPEED` 制約で CONSTANT を描画しないコースでも点いたままです（#776）。
- [判定タイミングの自動調整](./play-options.ja.md#判定タイミングと自動調整)が LR2 SILENT のプレイでは、組み込みと LR2 のプレイ画面と同じく、`judge[]` の表示（判定の文字とコンボの数字）を描きません（`resolveBeatorajaJudgeDisplayOps`）。beatoraja に SILENT はなく、LR2 は SILENT で NOWJUDGE / NOWCOMBO を隠します（#917）。
- ブレンドコード 4 と 9 は beatoraja の係数で合成します（`Skin.java` L663-L664 [V]）。コード 4 は描画先にソースの色を掛け、コード 9 は `src × (1 − dst)` を書きます。これは差の絶対値ではありません（src = dst = 0.5 で 0.25）。不透明なテクセルの色は WebGL・WebGPU とも beatoraja と完全に一致します。beatoraja はストレートな色を、アルファが表示されないウィンドウへ合成しますが、Be-Music は乗算済みの色を透明なキャンバスへ合成するため、2 点を合わせ込んでいます。完全に透明なテクセルは描画先を変えません（beatoraja はそのテクセルが持つ色をそのまま合成しますが、乗算済みの色にはその情報が残りません）。半透明のテクセルはその中間になります。また、どちらのコードもアルファは beatoraja の式ではなく通常の合成と同じ被覆を書きます。beatoraja の式のままだとキャンバスに穴が開くためです。式は `skin/beatoraja/blend.ts` とそのテストを参照してください（#1194）。

### 既知の未対応

- play 中に自己ベストが届くのは、スコアのタイマー（348-352）だけです。自己ベストの EX スコア（150・170）、それとの差（152・172）、スコアの rate（183・184 と、グラフの 112・113）、そのほかの number（76-89）は 0 か何も読みません。自己ベストのランクの op（320-327）と、rate を自己ベストと比べる op（335・1335）は点きません。
- ターゲットが届くのは、play のスコアのタイマー、number 121-123、グラフの 115 だけです。そのほかの number（108・128・135・136・151・153・157・158）と、result のターゲットの number はすべて、0 か何も読みません。play のグラフの 114 と、result のグラフの 114・115 も同じです。プレイをターゲットと比べる op（336・1336 と 352-354）は点きません。

## Browser player への配線

`@be-music/player-browser` は `loadBeatorajaThemeFromFiles()` を提供し、dropped browser `File[]` を `BeatorajaThemeBundle` に wrap します。
host はその bundle から、scene ごとのスキンのエントリを player-browser の `loadBeatorajaSceneKit()`（[player-browser.ja.md](./player-browser.ja.md#beatoraja-skin-と-theme-support)）で読み込みます。これはこの package の `loadBeatorajaSkin()` を 2 回（ヘッダーの読み込みと、プレイヤーのオプションでのスキンの読み込み。ホストがオプションをすでに持っていれば 1 回）、`source[]` 向けの `bundleBeatorajaSources()`、Pixi texture 向けの `loadBeatorajaTexturesFromBundle()`、CSS / bitmap font 向けの `loadBeatorajaFonts()` を呼び、エントリごとに保持します。
state は LR2 theme state と並列に保持されるため、player は両方の theme format を同時に保持できます。

browser renderer は select、decide、gameplay、result skin の共有 view として `BeatorajaPlaySkinView` を使います。
ファミリーのビューは `TEXT`、`NUM`、`OPTION`、timer、gauge、graph を [scene mapping](#scene-mapping) から読み、chart image、note layer、BGA layer、audio、result history など runtime 固有の部分を自分で提供します。
select 画面、decide 画面、play 画面、result 画面は player-browser の beatoraja の family view で、`createSelectScene`、`createDecideScene`、`createPlayScene`、`createResultScene` で作ります（[player-browser.ja.md](./player-browser-scenes.ja.md#選曲画面)）。select、decide、result の resolver でセッションのフレームを描き（result の view は `PlayResult` をそのまま読みます）、beatoraja の scene の timer をフレームごとに読みます。select の view は MODE と SORT の imageset のために一覧の位置の一覧の設定を読み（順番は `BEATORAJA_KEYS_FILTERS` と `BEATORAJA_SORTS`、設定の位置は `beatorajaKeysFilterIndex` と `beatorajaSortIndex` で決まります）。ボタンはインテントとして選曲画面のセッションに返ります。オプションのボタンは beatoraja の選曲画面と同じくプレイオプションを切り替えます（`resolveBeatorajaOptionButton`）。LNMODE（308）は LN MODE、`optiondp`（54）は OFF / FLIP / BATTLE / BATTLE AS、75・78・340・341・350-353・360・361 は表示タイミングの自動調整、ゲージオートシフト、判定アルゴリズム、ゲージシフトの下限、EXTRA NOTE の深さ、地雷・スクロール・ロングノートのモード、7 TO 9 です。RANDOM 1P / 2P（42 / 43）は Random 1P / Random 2P を beatoraja 0.8.9 の 10 個の枠でその順に切り替えます。フォーカスした譜面が PMS でなければ `Random.OPTION_GENERAL`（OFF、MIRROR、RANDOM、R-RANDOM、S-RANDOM、SPIRAL、H-RANDOM、ALL-SCR、RANDOM-EX、S-RANDOM-EX）、PMS なら `Random.OPTION_PMS`（OFF、MIRROR、RANDOM、R-RANDOM、S-RANDOM、SPIRAL、H-RANDOM、CONVERGE、RANDOM_PLAYABLE、S_RANDOM_PLAYABLE）です。もう一方の一覧の選択はその枠から進み、beatoraja にない選択（SCATTER など）は枠 0 として扱います。ラベルの画像も同じオプションを読み、RANDOM のラベルは枠の番号を表示します（`resolveBeatorajaPlayOptionIndex`）。PLAY と PRACTICE（315）は通常モードと練習モードで始めます。LNMODE の画像は beatoraja と同じく、選曲画面と決定画面ではプレイヤーの LN MODE を、プレイ画面とリザルト画面では遊んだ譜面のロングノートのモードを表示します。
play の view は `BeatorajaPlayBridge` を通して描きます。play の state は play のセッションの `PlayState` で、bridge は frame、判定、レーン操作ごとに mapping が解決した op と timer を適用します（[player-browser.ja.md](./player-browser-scenes.ja.md#プレイ画面)）。

browser gameplay path は parser が discovery する chart variant `5`、`7`、`9`、`10`、`14`、`24`、`24d` をすべて mount します。
keyboard mode のレーンは、upstream の `play24main.lua` が使う `1000` 番台 timer base (`bomb_1p_key10 = 1010` など) で参照します。これらは `runtime-ids.ts` に実装済みです。

## 互換性の境界

parser は意図的に permissive です。

- 未知の skin type は `'other'` として surface し error にしません。
- JSON の trailing comma (`,]`/`,}`) は parse 前に strip します。
- 整数 key と string key が混在する Lua table は record (string-keyed object) として返します。array vs record の判定は「全 key が 1..N の integer かつ `#t == N`」という厳密 rule で行います。
- `value` / `values` を持たない条件 group (`if` だけ) は silent に drop します (default theme でも no-op です)。

package は beatoraja 本家の `SkinObject` registry を実行しません。
raw skin tree と、その上に PixiJS scene を組むのに必要な helper 群のみを expose します。
