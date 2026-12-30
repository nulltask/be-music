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

| 拡張子                     | format                                                              | discovery                      |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------ |
| `*.json`                   | static JSON skin tree (trailing comma 含む。UTF-8 または Shift_JIS) | `JSON.parse` で eager に parse |
| `*.luaskin` + 兄弟 `*.lua` | `require()` で兄弟 module を読む Lua script                         | Fengari で評価 (下記参照)      |

どちらも `BeatorajaSkin` (full) / `BeatorajaSkinHeader` (selector UI summary) と一致する value を返します。

## Skin type

各 skin の `type` 数値 field は beatoraja 本家の `SkinType` enum（0-18）に対応します。19 は FOOTPEDAL のために加えた値です。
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
| 19   | `PLAY_FOOTPEDAL`     | play (`'fp'`)                    |

## Lua sandbox

`evaluateBeatorajaLuaSkin()` は Fengari の上に手作りした sandbox で entry script を実行します。
`base` / `table` / `string` / `math` / `utf8` / `coroutine` は開いています。`package` / `io` / `os` / `luajava` / `dofile` は、theme 自身のファイルだけを扱う実装（例: `dofile(skin_config.get_path("Play/lua/sp/info.lua"))`）に置き換え、悪意ある skin が theme の外に到達できないようにします。`load` と `loadfile` が読むのは Lua のソースだけで、バイトコードは読みません。読み込んだ chunk から見えるのは、sandbox のグローバルか、引数で渡したテーブルです（[`lua-load.ts`](../packages/skin-beatoraja/src/lua-load.ts)）。`loadstring` は nil です。beatoraja が使う LuaJ 3 にもありません。`debug` にあるのは `getmetatable` だけで、`collectgarbage` は何もしません。

script が実行できる命令は、skin の読み込みで 100,000,000、フレームごとの関数の呼び出し 1 回で 10,000,000 までです（[`lua-limits.ts`](../packages/skin-beatoraja/src/lua-limits.ts)、`BeatorajaLuaInstructions`）。coroutine と、`load` で読み込んだ chunk の中でも数え続け、`pcall` では止められません。上限を超えた関数は、その後は呼び出しません。`string.rep` に大きな回数を渡したときのように、ライブラリの呼び出し 1 回の中で行う処理は数えません。beatoraja に上限はありません。skin がタブを固まらせないようにする、Be-Music の方針です。試した実際の skin の読み込みは、約 214,000 命令で済みます。

beatoraja は skin を LuaJ（Lua 5.2 系）で動かし、Fengari は Lua 5.3 です。skin から違いが見える部分では、sandbox は LuaJ と同じ動作をします。

- 32 ビットに収まる整数値は、計算の途中経過によらず整数です。`"img_" .. 10 / 2` は `img_5` になります。32 ビットを超える和や積は、桁あふれせず浮動小数として続きます。ゼロの剰余は NaN で、小数のある数は Java の `float` の表記（`0.33333334`）で文字列になります。
- 整数を受け取る関数は小数を切り捨てます（`string.format("%d", 3.7)` は `3`）。
- `pairs` と `next` は、テーブルの配列部分を順番にたどってから、残りのキーに進みます。残りのキーの順番は、LuaJ ではハッシュで決まり、sandbox では追加した順です。
- `table.sort` は LuaJ のヒープソートと同じ結果になります。等しい要素の並びも LuaJ と同じで、比較関数の答えが矛盾していてもエラーになりません。
- `0xFFFFFFFF` は 4294967295 です。終わりが整数の最大値の `for` も、そこで終わります。
- エスケープにならない文字の前のバックスラッシュは、その文字だけを表します（`"\("` は `(`）。5.3 はスクリプト全体を読み込みません。`\u` もエスケープではありません。
- `os.time` は日付のテーブルを受け取れます。`os.difftime` もあります。
- `math.pow`、`atan2`、`cosh`、`sinh`、`tanh`、`ldexp`、`frexp` と `bit32` ライブラリも使えます。`//` や `utf8` など、5.3 にしかないものも動きます。

数とエスケープの扱いは `fengari-web` の bundle への patch で変えていて、[`patch-fengari.ts`](../packages/skin-beatoraja/scripts/patch-fengari.ts) で作ります。それ以外は [`lua-base.ts`](../packages/skin-beatoraja/src/lua-base.ts) にあります。

スキンが返すテーブルは、beatoraja の `LuaSkinLoader` と同じように読みます。リストはすべてのキーの値を受け取るので、途中に空きがあっても、要素に名前付きのものが混ざっていても（`dst = { {...}, stretch = 1 }`）、欠けるものはありません。関数が返す数は引用符付きでもよく、数でない値は 0 として扱います。timer がオフになるのは、`timer_off_value` を返したときと関数がエラーになったときだけです。シーンの開始より前の時刻を返しても、オンとして扱います。

`require()` は LuaJ の手順に従います（[`lua-package.ts`](../packages/skin-beatoraja/src/lua-package.ts)）。`package.loaded`、beatoraja が用意する module（`main_state`、`timer_util`、`event_util`、`luajava`）、`package.preload`、`package.path` が指すファイルの順に探します。
`package.path` の初期値は LuaJ の既定値に entry のフォルダーを加えたもので、beatoraja の作業ディレクトリから書いた形（`skin/<theme>/?.lua`）です。skin はここに追記できます。
どのパスでも見つからない module は、host が登録した `.lua`（entry の directory とその sub-directory、1 階層上）から名前で探します。
`package.searchpath` も使えます。自分自身を require する module は、LuaJ と同じく失敗します。

`os.clock()` は host が渡す scene の経過時間を秒単位で返します。これにより、WMII_FHD のレーザーやキー発光など、遅延付き Lua draw 条件が描画とともに進みます。標準ライブラリを除外した後、限定的な `os` / `io` の代替を用意します。プロセスの操作は何も実行しません（`os.execute` と `os.getenv` は nil を返します）。

beatoraja は `io.open` でスキンに実際のファイルを渡します [V]（[SkinLuaAccessor](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/skin/lua/SkinLuaAccessor.java#L318-L370)）。Be-Music には渡せるファイルシステムがないため、プラットフォーム上の方針として、`io` は theme のファイルを読み、スキンが書いた内容はメモリに置きます（[`lua-io.ts`](../packages/skin-beatoraja/src/lua-io.ts)）。host は、theme のどの画面にも同じファイルを渡します（`LoadBeatorajaSkinOptions.writtenFiles`）。

- スキンが書いた内容を先に、theme のファイルを次に探します。beatoraja のスキンプレビューと同じ順です。theme のファイルを追記や更新で開くと、メモリに写してから書き込みます。`io` で読めるのは、host がスキンより先に読み込んだファイルだけです。Web プレイヤーは、スクリプトや画像と一緒に `.txt` と `.csv` も読み込みます。`os.remove` と `os.rename` が扱うのは、スキンが書いたファイルだけです。
- 行を読むと、beatoraja の LuaJ と同じく復帰文字（CR）を除きます。
- どちらにもないファイルを読み取りで開くと、Lua の仕様どおり失敗します（`nil`、メッセージ、エラー番号 2）。`io.lines` はエラーを送出します。スキン自身の存在確認や `pcall` の分岐は、ファイルがないことを正しく検出できます。`close` 後のハンドルや、開いたモードに合わない操作も失敗を返します。
- スキンが書いた内容は、別の theme を読み込むかページを閉じるまで残り、次の画面や同じ theme のほかのスキンからも読めます。たとえば ModernChic のサイドメニューは、閉じたときの状態のまま戻ります。ディスクには保存せず、theme の外のファイルも読みません。host がファイルを渡さなければ、評価のたびに空から始まります。`io.open` の結果を確認せずに書き込むスキン（ModernChic のリザルト画面など）もそのまま動きます。
- `luajava` の `java.io.File` は、theme のファイルと skin が書いたファイルを見せます。使えるのは `exists`、`isFile`、`isDirectory`、`listFiles`、`getName`、`getPath`、`mkdir(s)` です（[`lua-java-file.ts`](../packages/skin-beatoraja/src/lua-java-file.ts)）。ほかに使える class は、`com.badlogic.gdx.Gdx`、`Gdx.input` の `Input` とその `Keys`・`Buttons`、コントローラーを 1 台も返さない `com.badlogic.gdx.controllers.Controllers` です。それ以外の class は空のテーブルなので、そのメソッド呼び出しは Lua のエラーになり、スキンは `pcall` で捕捉できます。beatoraja は、class を取り出した時点でエラーにします。
- `skin_config.file_path` は、beatoraja と同じく、`filepath[].name` ごとに選ばれたファイルかフォルダーの名前を返します。

`main_state` は、beatoraja の `MainStatePropertyLuaApiExporter` の呼び出しに、スキンの要素と同じ resolver で答えます（[`lua-main-state.ts`](../packages/skin-beatoraja/src/lua-main-state.ts)）。番号でもプロパティ名でも指定できるのは `option`、`number`、`float_number`、`text` で、ほかに `event_index`、`timer`、`offset`、スコア、自己ベストとライバル、ゲージ、音量があります。`event_index(id)` は `image.ref` の画像番号です（[レーンの判定値](#レーンの判定値)も同じです）。MODE/SORT と LNMODE はゼロ始まり、HS-FIX と CLEAR は beatoraja の番号順です。`set_timer(id, start)` が書き換えるのはカスタムアニメーション用タイマー 10000–19999 だけで、単位はマイクロ秒、停止は `timer_off_value` です。要素には同じフレームで反映し、不正な書き込みは false を返し、エンジンのタイマーは変わりません。カスタムタイマーは 1 つのスキンインスタンスだけに属します。ブラウザのスキンに触らせないものは、beatoraja で無効にしたときと同じ形で断ります。HTTP、`open_url`、イコライザー、エフェクトです。

`key_pressed`、`mouse_x`、`mouse_y` などの呼び出しは、そのフレームのキーボードとポインターを、libGDX のキーの名前と番号で返します。ポインターの位置は skin のキャンバスの左下から数え、初めて動くまでは -1 です。`input_pressed` は押しているレーンを返し、play の間だけ働きます。view が値を渡すだけで（`BeatorajaLuaInput`）、skin がイベントを受け取ることはありません。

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

## テキストで書く名前と script

beatoraja がプロパティを受け取る箇所のテキストは、プロパティの名前（`"draw": "autoplay_on"`。`!name` は反対の条件。[`property-names.ts`](../packages/skin-beatoraja/src/property-names.ts)）として読み、名前でなければ Lua の script（`"value": "number(71) .. \"!\""`。[`lua-scripts.ts`](../packages/skin-beatoraja/src/lua-scripts.ts)）として読みます。`op` の一覧の中に Lua の関数を書くこともできます。

- JSON の skin では、`main_state`、`timer_util`、`event_util` の呼び出しを、`skin_config` と並ぶグローバルとして使えます。引用符で囲んだ id は script です。
- Lua の skin では、これらを `require` で読み込みます。引用符で囲んだ id は id のままで、event も名前で指定できます。
- `draw` と `op` の項目には、[bmz-player](#bmz-player-の-id) の条件も書けます。`number(id)` か `event_index(id)` と数値の比較、`option(id)` を `&&` でつなぎます（`"number(19062) >= 10 && number(19062) < 100"`。[`bmz-conditions.ts`](../packages/skin-beatoraja/src/bmz-conditions.ts)）。Lua の skin でも JSON の skin でも読み方は同じです。beatoraja は `&&` を含むテキストを実行できないので、beatoraja 用の skin の script の読み方は変わりません。
- コンパイルできない script は、そのプロパティがないものとして扱い、console に警告を出します。

## custom number・include・clip

- **`number[]`**（beatoraja 0.9）：`{ name, min, max, def }` を整数で書きます。上限と下限が逆なら入れ替え、既定値はその範囲に収めます。値はプレイヤーがスキンのオプションの Numbers タブで決め、スキンは `skin_config.number[name]` で読みます。
- **`include`**：`{ "include": "parts/play.json" }` は、一覧の中ではそのファイルの項目に、オブジェクトや一覧の代わりに書いたときはそのファイルの内容に置き換わります。パスは、それを書いたファイルからの相対パスです。ファイルがなければ何も足しません。読み込んだファイルから、さらに別のファイルを読み込めます。パスにプレイヤーの選ぶ `filepath` が含まれるときは、選び直すたびに JSON を読み直します。beatoraja と同じく、`category`、`number`、`bpmgraph`、`hiddenCover`、`liftCover`、`pmchara` では使えません。
- **keyframe の `clip_x`・`clip_y`・`clip_w`・`clip_h`**：destination を切り抜きます。y は上向きで、ほかの項目と同じく keyframe の間を動きます。ボタンのクリックできる範囲も切り抜いた部分になります。beatoraja では、切り抜く前の範囲全体をクリックできます。
- **`offsetcenter`**：1-9 はテンキーの配置に対応し、offset で大きさが変わるときに動かない点を決めます。0 は中央です。`notes` の destination に指定すると、beatoraja 0.9.0 と同じく、拍に合わせて拡大するノートは offset を含めた自分の中央を基準に広がり、落ちていくノートと見えないノートも offset の分だけ動きます。
- **フォント**：`type`（0 はビットマップフォント、1 と 2 は distance field）と `fallback`（パス、または `{ path, type }`）を指定できます。
- **テキストの `overflow`**：0 は枠からはみ出し、1 は枠に収まるように縮め、2 は枠で切ります。`wrapping` のテキストでは無視します。

## 条件 group

JSON スキンの条件は、プレイヤーが選んだオプションを指します。`resolveBeatorajaSkinConditions()` が `JsonSkinSerializer` と同じく、スキンを読み込むときに採否を決めます。条件を書けるのは、スキンの配列の中と、`note`・`gauge`・`songlist`・`bga`・`practice`・`skinpreview` の位置です。後者では、最初に成り立った枝がそのオブジェクトになります。ヘッダーの読み込みでは条件をそのまま残します。

各 element list 内の `if`/`values`、`if`/`value` block は `flattenBeatorajaElements()` で flat な element stream に展開できます。
正規化 entry は active な `if` op-code を保持し、renderer は `isElementVisible()` で runtime に visibility を制御します。
負数 op は negation 扱い (op が active で**ない**ことを要求) です。

## Element normalization

package は読み込んだ skin tree を upstream に近い形で保持しつつ、renderer 向けには型付き normalizer を expose します。
normalizer は `src/elements/` 配下にあり、image、imageset、value、float-value、text、slider、note、judge、judge graph、gauge、gauge graph、BPM graph、timing visualizer、timing distribution graph、song list、custom event、direction（graph と slider element の `angle`）、destination、PM character、generic graph element を扱います。

destination normalization は keyframe、offset、op gate、interpolation data を renderer 非依存の object に変換します。
value / image helper は `divx` / `divy` cell math、frame の carry-forward、loop wrapping を解決するため、renderer は source JSON / Lua table を再解釈せずに現在 frame を sample できます。

field と違う型の値は、beatoraja と同じように変換します（`src/elements/convert.ts`）。
数値は引用符つき（`r = "10"`）でもよく、テキストは数値や真偽値でも書けます。数値は `float` の桁数で文字にします。

## Asset 解決

`resolveBeatorajaPath()` は entry skin file からの相対 path を解決します。
`..` segment、slash の normalize、case-insensitive lookup を honor します。
Windows で作成された beatoraja theme では、skin file 内 path と実 file の casing が違うことが多いためです。

`expandBeatorajaWildcard()` は `source[]` / `filepath[]` で使われる `*` pattern を sort した match に展開します。
user の `filepath[]` 選択がある場合は、`bundleBeatorajaSources()` がそれ（`filepathOverrides`）を wildcard より優先します。
それ以外は sort した最初の match が決定論的に選ばれます。

## Theme discovery

`discoverBeatorajaTheme()` は file map を walk し、scene 別 entry を持つ `BeatorajaTheme` を生成します。
play skin は variant ごと (`'7' / '5' / '9' / '10' / '14' / '24' / '24d' / 'fp'`) に group 化します。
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
いくつかの結果は入力 object ごとに保持します（graph の配列ごとの polyline、library course ごとの course view、timing の list ごとの early / late 数）。同じ frame で再度問い合わせても同じ配列が返ります。
`pnpm run check` はこの subpath を runtime-neutral と決定性の lint rule で検査し、test は Lua VM と skin parser を読み込まないことを確かめます。

| 画面   | 読むもの                                                             | resolver                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Play   | play state、engine の最新 frame、chart の情報、clock                 | `resolveBeatorajaPlayNumber`（number の表）、`resolveBeatorajaPlayText`、`resolveBeatorajaPlayStartOps`、`resolveBeatorajaPlayScoreOps`、`resolveBeatorajaCoverOps`、`resolveBeatorajaJudgeEffect`、`resolveBeatorajaLaneTimers`、`resolveBeatorajaFrameTimers`、`resolveBeatorajaSeekTimers`、`resolveBeatorajaGaugeState`、graph・slider・judge graph・judge state の resolver、`writeBeatorajaPlayOffset` |
| Result | `PlayResult`、最終 gauge、chart の `#TOTAL` と note の種類           | `resolveBeatorajaResultNumber`、`resolveBeatorajaResultOps`、`resolveBeatorajaResultText`、result の gauge と graph の resolver                                                                                                                                                                                                                                                                              |
| Select | フォーカス中の `LibraryEntry` とその chart の情報、一覧の設定、clock | `resolveBeatorajaSelectBarOps`、`resolveBeatorajaSelectNumber`、`resolveBeatorajaSelectText`、`resolveBeatorajaSelectRefValue`、`resolveBeatorajaSelectSliderValue`                                                                                                                                                                                                                                          |
| Decide | これから遊ぶ `LibraryChart`、play の読み込みの進み具合               | `resolveBeatorajaDecideOps`、`resolveBeatorajaDecideNumber`、`resolveBeatorajaDecideGraphValue`                                                                                                                                                                                                                                                                                                              |
| Course | `LibraryCourse`（bar）か `CourseView`（進行中の course）             | `resolveBeatorajaCourseBarOps`、`resolveBeatorajaCourseStageOps`、`resolveBeatorajaCourseText`                                                                                                                                                                                                                                                                                                               |
| Sound  | theme の file map                                                    | `discoverBeatorajaSystemSoundPaths`、`discoverBeatorajaSelectBGMPath`、`pickBeatorajaThemeBGMPaths`                                                                                                                                                                                                                                                                                                          |

beatoraja の `IntegerPropertyFactory` が 1 つの id に 1 通りで答えるのと同じく、画面どうしは表を共有します。

- score の表（`resolveBeatorajaScoreNumber`）：score とその rate、combo、判定数とその割合、early / late の内訳、gauge、chart の TOTAL。
- 比較の表（`comparison.ts`）：自己ベスト（150、152、170、172、183 / 184）、ターゲット（108、121-123、128、135 / 136、151、153、157 / 158、271）、次のランクまでの点数（154）と、op 320-327、335 / 1335、352-354、グラフの type 110-115。play 中の自己ベストとターゲットは、それまでに判定した note の割合で数えます。ターゲットに ghost があれば、ghost の値を使います。コースの結果には、beatoraja と同じく必ずターゲットがあります。プレイヤーの目標をコース全体のノート数に当てはめ、ランキングやライバルの目標では NO DATA（スコア 0）とします。
- chart の number（BPM、`#PLAYLEVEL`、`#TOTAL`、note の種類、密度、長さ）、プレイオプション（10、12、310-313）、時計、frame rate、音量。`#PLAYLEVEL` を数として読めない chart は、どの画面でもレベル 0 です。

画面が値を持たない id の number は、beatoraja の `Integer.MIN_VALUE` と同じく隠れます。0 とは読みません。

- **Play** は lane cover、白数字と緑数字、playhead の BPM、判定の表示ごとのずれ（525-527）、時間を加えます。beatoraja と同じく、lane cover と LIFT の number（14 / 314）は、オンでもオフでもプレイヤーが設定した高さです。効いている `#SCROLL` と `#SPEED`（play の scroll modifier を適用した後の値）に従うのは、これも beatoraja と同じく現在の白数字と緑数字（312 / 313）だけで、`#SCROLL` が 0 か負の間は 0 です。派生の number（1312〜1327）はどちらにも従いません（[§2.10](./format-compat-bms.ja.md#210-scroll-と-speed)）。312 / 313 は lane cover がオフの間はその分を引きませんが、派生の「lane cover on」（1312 / 1313 と、そこから 4 つおきの id）は、オフの間もプレイヤーが設定した lane cover の分を引きます。Be-Music では、beatoraja と違って lane cover と LIFT が新しい設定まで滑らかに動きます。その途中の高さに従う number は 312 / 313 だけです。
- **Result** は play 前の記録とその差（173、175、176、178、371）、平均のずれ（372 / 373）、timing の平均と標準偏差（374-377）を加えます。
- **Select** はフォーカス中の bar を読みます。chart ならその number と自己ベスト、folder なら chart の数と lamp（300、320-330）、どの bar でもプレイオプションです。遊んでいない bar では、score（100、72）、判定数、自己ベストの number（150、152、154、170、172、183 / 184）、プレイ時間（161 / 162）が 0 になり、EX スコアとその rate、最大コンボ、BP は隠れます。レベルのグラフ（103、105-109）は、beatoraja 0.9.0 の `getLevelRate` と同じく、5・10 鍵ではレベル 9、7・14 鍵では 12、9 鍵では 50、24・48 鍵では 10 で満タンになります。コースの bar では、曲名の text（10、12）がコース名です。
- **Decide** は chart、オプション、読み込みの進み具合（165）を読み、score の number は、遊んでいない bar と同じです。コースのステージでは、コースの op（290）とステージの op（280-283、最後のステージは 289）も点き、text 150-159 が各ステージの曲名になります。このとき曲名の text（10・12）はコース名ですが、サブタイトル・ジャンル・アーティスト（11、13-16）は beatoraja の `MusicDecide` と同じく、そのステージの曲のものです。LR2 スキンはコース名だけを表示します。
  select と decide のメイン BPM（92）は play が表示するもの、つまり最も多くの判定ノートが置かれた BPM（`@be-music/chart-model` の `resolveChartMainBPM`）で、呼び出し側が `mainBPM` として渡します。
  渡されなければヘッダーの BPM を読みます。

### Timer を data で返す

play の変化は、始める timer と止める timer を返します（`BeatorajaTimerChanges`）。
`start` はその場で（再）開始し、`startOnce` は play 中にまだ始まっていなければ開始し（失敗、各 side の note 終了、フルコンボ）、`stop` は止めて、それで gate された要素を隠します。gauge の満タン（44）は、満タンになるたびに始まり、減ると止まります。
呼び出し側が自分の clock で stamp し、1 回だけの timer の集合を持ちます。beatoraja の play の view の bridge（`BeatorajaPlayBridge`）がそうします。

- ロングノートの hold の timer（70-79、80-89）は、始点からノートが終わるまで動き、ルールセットの猶予の間にキーを離しても止まりません。HCN では、gauge が増えている間だけ動きます（`JudgeManager`）。
- リズムの timer（140）は、直前の小節線から 1 拍を 1000 ms として数え、STOP の間も進みます（`advanceBeatorajaRhythm`。beatoraja の `RhythmTimerProcessor`）。
- timer 141 は始まりません。beatoraja がこれを動かすのは譜面プレビューの間、つまり譜面の読み込み中に START か SELECT を押している間だけで（`BMSPlayer`）、Be-Music にはこのプレビューがありません。ModernChic は、これが動いている間、レーンに「Pattern Preview...」と表示します。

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

beatoraja 0.9 には、プレートの鍵盤とスクラッチを別々に表示する id もあります [V]。プレート 1-3 のタイミングの number 528-530（鍵盤）と 531-533（スクラッチ）、timer 240-242 と 243-245、1244 以降の FAST / SLOW の op です。プレートのその部分の最新の判定について上の表に従い、number は、その部分をまだ判定していない間は何も表示しません。シークすると消えます。

### 判定プレートの判定画像

`judge[]` の項目は、判定ごとの画像を PERFECT、GREAT、GOOD、BAD、POOR、MISS の順に持ちます。`images` や `numbers` に 7 つ目があれば、ゲージが満タンの間、PERFECT の代わりに使います。プレートは、そのプレートの最新の判定の画像を描きます [V]（[`SkinJudge`](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/play/SkinJudge.java#L98-L113)）。

- 見逃し POOR では 5 番目（POOR）、空POOR では 6 番目（MISS）の画像を描きます。6 番目の画像がないスキンでは何も描きません。
- `expandBeatorajaJudgeDestinations` は、プレートの判定の op（241-246、261-266、361-366）で画像を出し分けます。`prop.lua` に名前があるのは POPN 9 KEY の 3 枚目のプレートの PERFECT、GREAT、GOOD（361-363）だけで、BAD、POOR、MISS は beatoraja の `OPTION_3P_BAD`、`OPTION_3P_POOR`、`OPTION_3P_MISS`（364-366）です。

### 振る舞いの注記

- op 230-240 は 1P gauge の 10 % 刻みの範囲（240 は満タン）で、1240 は gauge がクリアできる間（0 より大きく border 以上）点きます。beatoraja の `GaugeDrawCondition` / `Gauge.isQualified` と LR2 の読み方です（#430）。
- number 101（`SCORE2`）は EX score です。beatoraja の `createScoreProperty` と LR2 の 101 の読み方です。100（`POINT`）は表示用の score です（#430）。
- rate は beatoraja の `ScoreDataProperty` のとおりです。play 中の 102 / 103 はそれまでに判定した note に対する EX score、115 / 116 は全 note に対する EX score です。result はどちらも全 note に対して読みます。いずれも 1/100 % 未満を切り捨てます。
- play では、空 POOR を含む最初の判定まで score がありません。beatoraja の `BMSPlayer.update` は、判定があったときだけ `ScoreDataProperty` に score を渡すためです。それまでは、EX score（71、101、171）、その rate（102、103、115、116、155、156）、判定数の割合（80-89）は何も描かず、72 は 0、score のグラフ（110、111）は空で、ランクの op はどれも点きません。
- 判定のグラフ（`judgegraph[]` の type 1 と 2）は、判定がノートを消費したときに、そのノートを判定の欄に移します。空POOR はノートを消費しないので、グラフは変わりません。シークの後に作り直すグラフでも同じです。beatoraja の `SkinNoteDistributionGraph` は各ノートの状態を読み、`JudgeManager.updateMicro` は `JudgeProperty.judgeVanish` が true の判定でだけノートの状態を変えます。
- number 420 は engine の `emptyPoor`（beatoraja の MISS）を読み、426 は POOR + MISS、427 は BAD + POOR + MISS を読みます。LR2 の表示上の POOR に空 POOR が含まれる結果では `judgedPoor` を使います。LR2 が POOR に数える地雷は、426 と 427 には含まれますが、ノーツの判定ではないので、コンボ切れ（425）と判定済みのノーツ数には含めません。engine は空 POOR のずれを判定と一緒に渡すだけで、判定数の内訳には入れません。そのため、空 POOR はすべて early（421）として数え、421 + 422 は 420 のままです。
- beatoraja と同じく、late でない判定はすべて early として数えます（410-419 など）。ずれが 0 ms の判定と、オートプレイのノートも early です。LR2 の FAST と SLOW は、これらを数えません。見逃したノートは late で、charge note の終端も同じです。
- コースの結果は、各ステージの early と late を合計します。内訳のないステージが 1 つでもあれば、これらの number は出さず、423 / 424 は全体の FAST と SLOW を読みます。
- コースの結果は、コース名（10・12）の下に、最後に遊んだステージの曲を表示します。サブタイトル・ジャンル・アーティスト（11、13-16）、レベル、難易度、BPM、種類ごとのノーツ数、画像がその曲のものです。beatoraja の `CourseResult` が、そのステージの残した曲のデータを読むためです。ノーツ数（74・106）はコース全体の数です。LR2 スキンと Be-Music Skin は、サブタイトルに到達したステージ数を、曲の情報に最初のステージのものを表示します。
- コースの結果では、beatoraja 0.9.0 の `CourseResult` と同じく、平均のずれ（372 / 373）と timing の平均・標準偏差（374-377）を全ステージから求め、プレイヤーのオプションのターゲットをコース全体に当てはめて比べます。たどり着かなかったステージのずれは加えませんが、ノート数には数えます。ランキングとライバルのターゲットにはコースのスコアがないため、NO DATA（スコア 0）と比べます。
- ターゲットのスコアに届いたときの timer 352 は、beatoraja 0.9.0 と同じく、ターゲットのないプレイでは動きません。
- 判定のずれを示す表示（timing visualizer）と timing の分布が扱うのは、キーを押した判定のずれだけです（`JudgeManager.updateMicro`）。見逃したノートでは変わりません。
- result は max combo を combo（104）としても読みます。
- gauge の number（107・407）は、play でも result でも、ゲージの元の目盛りの値を整数に切り捨てて読みます。120 まである 9 KEY の
  ゲージでは、割合なら 95 になるところで 114 を読みます。
- result の number 71・75・76（と同じ値の 171・174・177）は、終わったプレイの EX スコア・最大コンボ・BP です。beatoraja の `createScoreProperty`・`createMaxComboProperty`・`createMissCountProperty` が `AbstractResult.getNewScore()` を読むのと同じです。LR2 では自己ベストの値です。BP は `ScoreData.getMinbp()` で、BAD・POOR・空 POOR（beatoraja の MISS）に、途中で終わったプレイが判定しなかったノーツを足したものです（`BMSPlayer.createScoreData`）。プレイが自己ベストに残す BP と同じ値で、コースの result では到達しなかったステージのノーツも数えます（`courseRun.missCount`）。play は 71 でその時点の EX スコア、75 で最大コンボを読み、76 は何も描きません。選曲画面ではどれも自己ベストの値です。
- result は、プレイをそのプレイより前の自己ベストと比べます（`BeatorajaResultInput.previousBest`）。beatoraja の `AbstractResult.getOldScore()` と同じです。読むのは自己ベストの EX スコア（150・170）、最大コンボ（173）、BP（176）、クリアランプ（371。number と画像の `ref` の両方）と、プレイから自己ベストを引いた差（152 と 172、175、178）で、プレイのほうが悪ければ差は負になります。記録がなければ、EX スコアとランプは 0（NO PLAY）、152 と 172 はプレイの EX スコアそのもの、173・175・176・178 は何も描きません。最大コンボや BP を持たない記録でも、その number は何も描きません。183 / 184 とグラフの 112・113 は、全ノーツに対する自己ベストの EX スコアの rate で、記録がなければ 0 です。コースの result はコースの記録と、ステージの result はその譜面の記録と比べます。プレイヤーは、プレイが記録を更新する前に記録を読みます（`MusicResult` / `CourseResult.updateScoreDatabase`）。リプレイや AUTO のように記録を残さないプレイは、保存されている記録と比べます。
- 同じ記録が result の op も点けます。全ノーツに対する自己ベストの EX スコアのランク（320 AAA … 327 F のどれか 1 つ）と、プレイが自己ベストを上回ったか並んだかを示す op で、EX スコア（330 / 1330）、最大コンボ（331 / 1331）、BP（332 / 1332）、スコアの rate（335 / 1335）をそれぞれ別に比べます。335 と 1335 は beatoraja の `OPTION_UPDATE_SCORERANK` と `OPTION_DRAW_SCORERANK` ですが、比べるのはランクの文字ではなく rate（`getNowRate` と `getBestScoreRate`）なので、330 と 1330 に従います。beatoraja は初めてのプレイを空の `ScoreData`（EX スコアと最大コンボは 0、`minbp` は `Integer.MAX_VALUE`）と比べます。そのため、初めてのプレイでは 332 が必ず点き、330・331・335 も点きます（スコアや最大コンボが 0 なら 1330・1331・1335）。ランクは 0 の記録のランクである 327 です。ランプだけの記録のように、記録が持たない項目も同じように比べます。ノーツのない譜面では、プレイの rate が 100 %、記録の rate が 0 % になるので、335 と 327 が点き、プレイ自身のランクは点きません。
- play と result の 72 は最大の EX スコア（ノーツ数 × 2）、155 / 156 は 115 / 116 と同じ、全ノーツに対する rate です。154 は 27 分の 1 刻みの次のランクまでの EX スコアで、AAA 以上では最大の EX スコアまでの差です（`beatorajaNextRankDistance`）。`ScoreDataProperty.getNextRank` と同じく、全ノーツに対する rate でランクを選び、差はそれまでに判定したノーツに対して求めます。beatoraja は `float` で計算し、Be-Music も同じ丸め方をするので、正確な値より 1 大きくなる場合が少しあります。
- play 中の 1P のランクの op（200-207）とその「now」の値（340-347）は、それまでに判定した note に対する EX score のランクで、beatoraja の `createNowRank` が `ScoreDataProperty.nowrate` を読むとおりです。最初の判定まではどれも点きません。最初の note より前の空 POOR では AAA が点きます（0 note 中の 0 は 100 % です）。note のない譜面ではどれも点きません（#430）。
- 汎用のランクの op（220-227）は、全 note に対する EX score が届いたランクをすべて点けます（`beatorajaGenericRankOps`）。beatoraja の `BooleanPropertyFactory` が `ScoreDataProperty.qualifyRank`（`rate >= border / 27`）を読むとおりで、AAA なら 8 つすべて、どの score でも F が点き、note のない譜面ではどれも点きません。`computeGenericRankOp` はそのうち最も高いランクを 1 つ返します。
- リプレイスロット（[replay.ja.md](./replay-browser.ja.md#リプレイスロット)）：選曲画面では op 196 / 197（スロット 1 が空 / リプレイあり）、1196 / 1197、1199 / 1200、1202 / 1203（スロット 2-4）がカーソルの下のバーに従い、1205-1208 が選んだスロットを示し、リプレイボタン（19、316-318）がそのスロットを再生します。リザルト画面では各スロットが none・exists・saved の op（196-198、1196-1204）のどれかを点け、リプレイボタンがそのスロットに保存します（`resolveBeatorajaSelectReplayOps`、`resolveBeatorajaResultReplayOps`、`beatorajaReplayButtonSlot`）。beatoraja の `createReplayProperty` と `getReplayEventConsumer` と同じです。リザルトのスキンのボタンをタップすると、そのボタンだけが働き、画面は先へ進みません。
- テーマの `resultclose` と `course_close`（`pickBeatorajaThemeBGMPaths` の `resultClose` / `courseClose`）は、リザルトとコースのリザルトを閉じる音です。beatoraja にはリプレイを保存したときの音はありません。
- beatoraja にとって別の意味を持つ LR2 の番号がいくつかあります（`IntegerPropertyFactory`、`BooleanPropertyFactory`、`StringPropertyFactory`）。number 92 はメイン BPM（LR2 ではインターネットランキングの順位）、op 400 は CONSTANT のオプション（LR2 ではキーコンフィグのページ）です。beatoraja には number 38-41・93-94、text 17-29、op 34 がないので、何も読みません（#430）。
- op 400（CONSTANT）は、プレイヤーが[表示用 CONSTANT](./play-options.ja.md#表示用-constant)をオンにしている間、beatoraja 0.9.0 と同じく、選曲画面からリザルト画面までのすべての画面で点きます（`resolveBeatorajaConstantOps`）。beatoraja の `BooleanPropertyFactory` がプレイヤーのプレイ設定を読むとおり、`NO_SPEED` 制約で CONSTANT を描画しないコースでも点いたままです（#776）。
- [判定タイミングの自動調整](./play-options.ja.md#判定タイミングと自動調整)が LR2 SILENT のプレイでは、組み込みと LR2 のプレイ画面と同じく、`judge[]` の表示（判定の文字とコンボの数字）を描きません（`resolveBeatorajaJudgeDisplayOps`）。beatoraja に SILENT はなく、LR2 は SILENT で NOWJUDGE / NOWCOMBO を隠します（#917）。プレイヤーの `judgeDisplay: 'OFF'` と、譜面の `#OPTION 774:CRAZY_HIDJUDGE` でも同じように隠れます。
- ブレンドコード 2 は加算で、3 も加算です。beatoraja は 3 で減算を設定しますが、描く前に加算へ戻します（`Skin.java` の `preDraw` [V]）。コード 4 と 9 は beatoraja の係数で合成します（`Skin.java` L663-L664 [V]）。コード 4 は描画先にソースの色を掛け、コード 9 は `src × (1 − dst)` を書きます。これは差の絶対値ではありません（src = dst = 0.5 で 0.25）。不透明なテクセルの色は WebGL・WebGPU とも beatoraja と完全に一致します。beatoraja はストレートな色を、アルファが表示されないウィンドウへ合成しますが、Be-Music は乗算済みの色を透明なキャンバスへ合成するため、2 点を合わせ込んでいます。完全に透明なテクセルは描画先を変えません（beatoraja はそのテクセルが持つ色をそのまま合成しますが、乗算済みの色にはその情報が残りません）。半透明のテクセルはその中間になります。また、どちらのコードもアルファは beatoraja の式ではなく通常の合成と同じ被覆を書きます。beatoraja の式のままだとキャンバスに穴が開くためです。式は `skin/beatoraja/blend.ts` とそのテストを参照してください（#1194）。
- ゲージ上昇の timer（42 / 43）は、これを使って描くスキンのために、PERFECT・GREAT のたびに始まります。beatoraja 0.9 は定義だけして始めません。

### bmz-player の id

[bmz-player](https://github.com/hyrorre/bmz-player) は、beatoraja の id に独自の id を足しています。beatoraja スキンと、[beatoraja 向けに書かれた LR2 スキン](./lr2-skin.ja.md#beatoraja-向けに書かれたスキン)は、そのうち下の表にある decide・play・result 画面の id を使えます。beatoraja の id の意味は変わりません。beatoraja スキンが自分のオプションに割り当てた op は、スキンのものとして扱います。result 画面で START と SELECT を読めるのは、beatoraja スキンだけです。挙動は bmz-player の `docs/skin.md`（`4ba148f1e3f20763555fbc5225c1d9e6dc559068`）に合わせています（`bmz-ids.ts`、`scene/bmz*.ts`）。

| id                                                     | 画面         | 読む内容                                                                                             |
| ------------------------------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------- |
| 1900-1902、1916-1918                                   | 3 画面       | ハイスピード：FLOATING かどうか、緑数字、NORMAL か CLASSIC か、NORMAL のレベル                       |
| 1903-1915、20500、20501                                | 3 画面       | 判定に使うキーモード。1904 はスクラッチを含むレーン数                                                |
| 19180-19188、20502、20503                              | 3 画面       | BATTLE や 7 TO 9 を適用する前の、chart 自体のキーモード                                              |
| 1920、1921、1928、timer 19000、19001、19008、19009     | play、result | START（E1）と SELECT（E2）                                                                           |
| 1970                                                   | 3 画面       | play を始めたときのセッションモード：0 は NORMAL、1 は PRACTICE、2 は AUTOPLAY、3 は AUTOPLAY BATTLE |
| 1971-1985                                              | play、result | 現在・次・最寄りのランクと、その境界からの EX スコアの差                                             |
| 1986                                                   | 3 画面       | この play の前に、その chart の記録がなかった                                                        |
| 1987、1988-1991                                        | 3 画面       | 判定ルールセット：beatoraja、DX、LR2                                                                 |
| timer 19010-19015、19020-19055                         | play         | 判定プレートごとの、スクラッチと鍵盤それぞれの直前の判定：PERFECT、FAST、SLOW と timing              |
| 19170                                                  | play         | 1P の直前の判定の向き：0 はなし、1 は FAST、2 は SLOW                                                |
| 19060-19067、timer 19068、19069                        | play         | BPM × `#SCROLL` の次の変化                                                                           |
| timer 19075                                            | play         | リザルトの確定：全ノートの判定が済み、遅い側の受付も終わった                                         |
| 19100、19110-19149                                     | result       | コースの各ステージの EX スコア、gauge、BP、rate                                                      |
| 19150-19159                                            | 3 画面       | ロングノートの扱い：AUTO（既定の種類つき）か FORCE か                                                |
| 19190-19196                                            | 3 画面       | chart に書かれたロングノートの種類                                                                   |
| text 20100、20103、op 20101、20104、timer 20102、20105 | play         | chart のテキスト（チャンネル 99 の `#TEXTxx`）とミス時のテキスト（`#TEXT00`）                        |
| text 20400、20401-20410、op 20411                      | 3 画面       | その chart を載せている難易度表（`★11 sl7`）：全部、先頭から 10 件を 1 件ずつ、1 件でもあるかどうか  |

- **値**：値のない number と画像の index は隠れ、text は空になります。Lua の `event_index()` は、beatoraja の id なら `Integer.MIN_VALUE` を返すところで、これらの id には 0 を返します。
- **chart のテキスト**：スキンが text 20100 か 20103 を一度読むと、スキンを読み込み直すまで、Be-Music 自身はテキストを表示しません。READY の間と、最初のテキストのイベントより前は空です。
- **BPM の変化**：op 19064 と timer 19068 は、スキンに `"bmzBpmChangePreview": { "leadMs": 2000 }` の宣言があるときだけ動きます（既定は 2000、範囲は 0 から 10000）。STOP は BPM 0 として数えます。残り時間は実時間で、chart のテキストの timer は chart の時間で進みます。REMOVE では予告する変化がなくなり、負の BPM による折り返しより後の変化も予告しません。
- **リザルトの確定**：失敗した play とプレイヤーが途中で抜けた play では、timer 19075 は始まりません。
- **セッションモード**：リプレイの再生中は NORMAL です。コースは、AUTO PLAY なら AUTOPLAY、それ以外は NORMAL です。PRACTICE の play は result 画面に進まないので、result 画面が PRACTICE になることはありません。
- **難易度表**：プレイヤーの表の順に並べ、同じ表の中では曲リストに出てくる順に並べます。レベルは表に書かれたとおりに出します。chart は SHA-256 で照合し、どちらかに SHA-256 がなければ MD5 で照合します。コースの decide 画面、ステージの result 画面、コースの result 画面では空です。ステージの play 画面では、そのステージの chart の表を出します。NONSTOP の play は複数の chart をつないだ 1 つの chart なので、空です。
- **表の読み込み**：LR2 と beatoraja の選曲画面には表のフォルダがありません。そのため Be-Music Play は、beatoraja のテーマか、beatoraja 向けに書かれた LR2 の decide・play・result スキンを使っているあいだ、表の曲リストをバックグラウンドで読みます（`app-play` の `services/table-levels.ts`）。読んだリストは、表と同じく 1 日保存します。読み終わるまで text は空です。

bmz-player と Be-Music で違う点：

- NORMAL でも CLASSIC でもないハイスピードは、CLASSIC として読みます。
- FLOATING の目標値は、beatoraja の緑数字の尺度です。
- Be-Music に LR2oraja のルールセットはないので、1989（LR2oraja）は点きません。bmz-player にないルールセットでは、4 つのどれも点きません。
- ランク差の向きの設定（1971-1973）は、次のランクに固定です。
- bmz-player の AUTOPLAY BATTLE は、選んで始めるモードです。Be-Music では、2 人用の BATTLE で AUTO PLAY にした play がこれに当たります。Be-Music のゴーストはセッションモードではないので、G-BATTLE（4）にはなりません。
- bmz-player は、プレイヤーの IR アカウントの表をほかの表の後ろに並べます。Be-Music にはこの表がありません。

次の id は、機能かデータがないため、この 3 画面でも未実装です：E3 と E4 の入力（1922-1927、timer 19002-19007）、7 KEY から 6 KEY・8 KEY への変換の op（19189 と 19197）、自己ベストの配置（19200-19203）、システムメッセージ（20300 と 20301）、result のルールの text（1014 と 1015）、拡張した配置の index（344 と 345）、result のランキングを全体とライバルで切り替える id（1964-1969）。Lua の `main_state.difficulty_tables()` もありません。bmz-player の選曲画面の id も実装していません。

### 既知の未対応

Be-Music にデータがないため、次の id は何も読みません。

- ランキングのランプ別のクリア人数（202-219、222-225、230-240。FULL COMBO は読みます）、ランキングの一覧に並ぶプレイヤー（380-399、text 120-129）、ライバルの判定数（280-289）。Scoreboard の集計に含まれていません
- 難易度表のレベルのフォルダから始めていない play での text 1001-1003。そのフォルダを表示するのは、内蔵の選曲画面だけです
- decide、play、result の画面での、最後に遊んだ日付（243-249）

Be-Music が判定数を残すようになる前の記録では、EX スコアの自己ベストを更新するまで、判定数（選曲画面の 80-89、110-114、410-427）は何も描きません。それより前のプレイは、クリア回数にも失敗回数にも数えません（78・79）。

次のものは、対応する機能か画面がないため、実装していません。

- イコライザーとエフェクト。number 50-56・60-65 は 0、画像 20-29 はオフのままで、ボタン 20-29 と slider 10-16・20-25 は何もしません
- play の中で開く practice の設定画面（op 1080、slider 27）。Be-Music では、play の前にダイアログで PRACTICE を設定します
- スキン選択とキーコンフィグの画面（slider 7、op 401・402・3100-3116）と、ランキングだけの画面（slider 8 は順位を表示しますが、ドラッグはできません）
- コースの成績のトロフィーの op（118、119、121、125-131、1128-1131）
- 選曲画面の text 3（ターゲットの名前）
- ボタン 73・79・80・82・88・211-213・289・290・342・344・345 と、0 と読む画像 61-63・80・82・342
- Lua からのゲームコントローラーの読み取りと、Lua が読むポインターを動かさないタップ

## Browser player への配線

`@be-music/player-browser` は `loadBeatorajaThemeFromFiles()` を提供し、dropped browser `File[]` を `BeatorajaThemeBundle` に wrap します。
host はその bundle から、scene ごとのスキンのエントリを player-browser の `loadBeatorajaSceneKit()`（[player-browser.ja.md](./player-browser.ja.md#beatoraja-skin-と-theme-support)）で読み込みます。これはこの package の `loadBeatorajaSkin()` を 2 回（ヘッダーの読み込みと、プレイヤーのオプションでのスキンの読み込み。ホストがオプションをすでに持っていれば 1 回）、`source[]` 向けの `bundleBeatorajaSources()`、Pixi texture 向けの `loadBeatorajaTexturesFromBundle()`、CSS / bitmap font 向けの `loadBeatorajaFonts()` を呼び、エントリごとに保持します。
state は LR2 theme state と並列に保持されるため、player は両方の theme format を同時に保持できます。

browser renderer は select、decide、gameplay、result skin の共有 view として `BeatorajaPlaySkinView` を使います。
ファミリーのビューは `TEXT`、`NUM`、`OPTION`、timer、gauge、graph を [scene mapping](#scene-mapping) から読み、chart image、note layer、BGA layer、audio、result history など runtime 固有の部分を自分で提供します。
select 画面、decide 画面、play 画面、result 画面は player-browser の beatoraja の family view で、`createSelectScene`、`createDecideScene`、`createPlayScene`、`createResultScene` で作ります（[player-browser.ja.md](./player-browser-scenes.ja.md#選曲画面)）。select、decide、result の resolver でセッションのフレームを描き（result の view は `PlayResult` をそのまま読みます）、beatoraja の scene の timer をフレームごとに読みます。select の view は MODE と SORT の imageset のために一覧の位置の一覧の設定を読み（順番は `BEATORAJA_KEYS_FILTERS` と `BEATORAJA_SORTS`、設定の位置は `beatorajaKeysFilterIndex` と `beatorajaSortIndex` で決まります）。ボタンはインテントとして選曲画面のセッションに返ります。MODE のボタンとキーボードは、beatoraja の `ModeFilter` の順（ALL、7、14、9、5、10、24、24 DOUBLE）で切り替えます（`BEATORAJA_KEYS_FILTER_CYCLE`）。オプションのボタンは beatoraja の選曲画面と同じくプレイオプションを切り替えます（`resolveBeatorajaOptionButton`）。LNMODE（308）は LN MODE、`optiondp`（54）は OFF / FLIP / BATTLE / BATTLE AS、75・78・340・341・350-353・360・361 は表示タイミングの自動調整、ゲージオートシフト、判定アルゴリズム、ゲージシフトの下限、EXTRA NOTE の深さ、地雷・スクロール・ロングノートのモード、7 TO 9 です。ゲージ（40 / 41）、HIDDEN / SUDDEN（50 / 51）、HS-FIX（55）、BATTLE（56）、BGA（72）、レーンカバー・LIFT・HIDDEN+（330-332）、ガイド SE（343）、KEY MODE CONVERT（355）とその AUTO スクラッチ（356）、CONSTANT（400）のボタンも、それぞれのオプションを切り替えます。RANDOM 1P / 2P（42 / 43）は Random 1P / Random 2P を beatoraja 0.8.9 の 10 個の枠でその順に切り替えます。フォーカスした譜面が PMS でなければ `Random.OPTION_GENERAL`（OFF、MIRROR、RANDOM、R-RANDOM、S-RANDOM、SPIRAL、H-RANDOM、ALL-SCR、RANDOM-EX、S-RANDOM-EX）、PMS なら `Random.OPTION_PMS`（OFF、MIRROR、RANDOM、R-RANDOM、S-RANDOM、SPIRAL、H-RANDOM、CONVERGE、RANDOM_PLAYABLE、S_RANDOM_PLAYABLE）です。もう一方の一覧の選択はその枠から進み、beatoraja にない選択（SCATTER など）は枠 0 として扱います。ラベルの画像も同じオプションを読み、RANDOM のラベルは枠の番号を表示します（`resolveBeatorajaPlayOptionIndex`）。PLAY と PRACTICE（315）は通常モードと練習モードで始めます。LNMODE の画像は beatoraja と同じく、選曲画面ではプレイヤーの LN MODE を表示します。それより後の画面では譜面自身が指定したモードを表示し、指定のない譜面ではプレイヤーの LN MODE を表示します。
play の view は `BeatorajaPlayBridge` を通して描きます。play の state は play のセッションの `PlayState` で、bridge は frame、判定、レーン操作ごとに mapping が解決した op と timer を適用します（[player-browser.ja.md](./player-browser-scenes.ja.md#プレイ画面)）。

スキンは、プレイヤー自身の設定を読んで変更できます。変更した値は Options ダイアログに反映し、次回も使います。

- **音量**（number 57-59、slider 17-19、`main_state.volume_*`、`set_volume_*`）は Master、Key sound、BGM で、どの画面でも整数の % で扱います。Mute は Be-Music だけのスイッチで、スキンはミュート前の音量を読んで変更します。
- **slider** のうち `changeable` のものは、押した位置と、押したまま動かした位置に従います。範囲は、`SkinSlider` と同じく、slider の幅のまま、rect の端から `range` の方向に伸びます。ドラッグで変えられるのは、どの画面でも音量と、選曲画面の曲の一覧（type 1）です。ほかは値を表示するだけで、その多くは beatoraja でも同じです。
- **リプレイのスロット**（選曲画面の画像とボタン 321-324）は、スロットごとの保存の条件を表示して切り替えます。Shift を押しながら、またはボタンの反対側の半分をクリックすると、逆の順に進みます。LR2 の条件では、最も近い beatoraja の条件の画像を描きます。
- **ボタン 13** は Options ダイアログのレーンのキーの設定を、ボタン 14 はスキン自身のオプションを開きます。
- **op 60-62** は、そのプレイで自己ベストのスコアを更新できるかどうかを示します。選曲、decide、play の画面は選んでいるオプションから、result は記録したリプレイから判断します。PRACTICE と、シークした play は保存しません。

プレイヤーがサインインしている間は、Scoreboard が beatoraja のインターネットランキングの代わりになります。対象は number 179・180・182・200・220・226-229・241・242、slider 8、timer 172-174、op 50・51・603・604・606・608、text 1020（Scoreboard の名前）と 1021（Scoreboard でのプレイヤーの名前）です。ライバルは、フォルダを開いているライバルか、その譜面の EX スコアが最も高いライバルです。そのスコアとの比較、ランプ（371、`songlist.rivallamp`）、text 1、op 624・625 に使います。サインインしていなければ、ランキングはオフラインと読みます。

browser gameplay path は parser が discovery する chart variant `5`、`7`、`9`、`10`、`14`、`24`、`24d`、`fp` をすべて mount します。
keyboard mode のレーンは、upstream の `play24main.lua` が使う `1000` 番台 timer base (`bomb_1p_key10 = 1010` など) で参照します。これらは `runtime-ids.ts` に実装済みです。

### 描画

`BeatorajaPlaySkinView` は、beatoraja の `Skin` と各オブジェクトのとおりにスキンを描きます。

- **順序**：`destination[]` の要素をスキンの順に描きます。`judge`・`note`・`bga` は、その id の位置に描きます。`judge` は判定の文字とコンボの数字を表し、`bga` が複数あるスキンではそれぞれに BGA を表示します。
- **表示の条件**：timer が動いていて、条件が成り立つ間だけ表示します。条件は op と `draw` の両方です（`JSONSkinLoader.setDestination` は op の条件に `draw` を加えます）。0.8.9 より前は、`draw` があれば op を調べませんでした。`loop` が最後の keyframe より後の要素は、最初の keyframe に戻ります。
- **位置**：`stretch`、`center`、`angle`、`acc` と、列挙した offset に従います。幅か高さが負なら画像を反転し、バーと分布のグラフは逆向きに伸ばします。
- **Offset**：play のスキンには、スキン自身の offset のほかに、プレイヤーが設定できるものが 4 つあります（`normalizeBeatorajaSkinCustomOffsets`）。「All offset(%)」（10）はスキン全体を左下を基準に移動・拡大し、「Notes offset」（30）、「Judge offset」（32）、「Judge Detail offset」（33）は、それを列挙した要素に働きます。スキンが宣言した offset は、どの画面でも働きます。
- **ノート**：高さは `note.size` かレーンの画像の高さで、画像の timer と cycle でコマを進め、拍に合わせて大きくなります（`note.expansionrate`）。hell charge note は、gauge への働きに応じた本体を表示します。`note.dst2` があれば、見逃したノートと BAD になったノートは判定ラインの下へ落ちます。
- **判定**：`shift` のある文字は、コンボの数字の半分だけ左へ寄ります。数字は、文字からの相対位置に描き、文字が動く間も隣に付いて動きます。レーンは、スキンにある判定プレートの数で割り振ります（`lane * plates / lanes`）。プレートが 1 枚のスキンでは、9 KEY や double play でも、すべての判定をそのプレートに表示します。
- **テキスト**：libGDX と同じく、大文字の上端を destination の上端に合わせます。TTF と `.fnt` のテキストは、影（`shadowOffsetX` / `shadowOffsetY`）を文字の半分の明るさの色で描きます。distance field のフォントは、beatoraja の shader で縁取りとぼかした影も描きます。ほかのフォントに縁取りがないのは beatoraja と同じです。フォントにない文字は、`fallback` のフォント、ブラウザのフォントの順に探して描きます。Lua の関数が nil を返したテキストは「nil」と表示し、関数がエラーになったテキストは空になります。
- **数字**：`value` と `floatvalue` の数字の並びは、行ごとに順に数えたマスの数だけで決まります。1 コマは、`value` では 24・10・11 マス、`floatvalue` では 26・24・22・12・11 マスです。`digit` のない `value` は何も表示しません。
- **小節線と BGA**：`note.group` の線と `bga` も、ほかの destination と同じ手順で描きます。keyframe、timer、条件、Lua、blend、offset がすべて働き、小節線の画像はアニメーションもします。小節線、BPM の線、停止の線の keyframe は、play の開始（開始前は画面の表示）から数え、judge timing の分だけずらします。線は、その拍が LIFT で縮んだレーンの中にある間だけ表示します。線そのものが LIFT で動くのは、`offset` に 3 があるときだけです。
- **BGA**：`stretch` のない `bga` の destination は、プレイヤーの BGA size に従います。EXTEND は beatoraja の既定と同じく、縦横比を保って枠の中に収め、NORMAL も同じく収めますが、元の大きさより拡大はしません。余った部分には、後ろのスキンが見えます。`#BGAOVERFLOW` のある譜面では、destination 全体を使います。
- **ゲージ**：play の途中で gauge が変わっても、マスの数は変わりません。オプション（7 TO 9、BATTLE）でモードが変わった play では、そのモードのどの border もマスの境目に来るように、マスの数を決め直します（`resolveBeatorajaGaugeParts`）。beatoraja の判定では、50 マスが 7 TO 9 で 96 マスになります。
- **グラフ**：BPM、ノート、判定、gauge、timing のグラフは、beatoraja と同じ pixel で組み立ててから destination に引き伸ばします。ノートと判定のグラフの横軸は、譜面の終わりまでを秒単位に切り上げた長さで、ノートのグラフが 1 秒長くなります。BPM のグラフは譜面の終わりの 1 秒後までで、BPM に `#SCROLL` を掛けた値を描き、停止は 0 です。
- **動画**：動画の `source[]` は、画面の始まりから無音で繰り返し再生し、切り出した画像には全体を表示します。テーマは動画を読まずに読み込み、スキンが指定したときに 1 本ずつ読みます。ブラウザが再生できない動画は、BGA と同じく先に変換します。
- **曲の一覧**：`songlist` を `BarRenderer` と同じように描きます。各枠のバーは、中身（曲、フォルダ、難易度表、コース、手元にない譜面）に応じた画像を `imageset` から選びます。タイトル、レベル、ランプ、トロフィー、ラベル（LN、CN、HCN、RANDOM、地雷）、フォルダのグラフは、バーの左下を基準に、種類ごとに全部のバーへ重ねます。カーソルが動くと、バーは隣の枠へ滑り、位置は常に整数の pixel です。ライブラリに追加してから 24 時間以内の譜面と、それを含むフォルダには、`songlist.text` の 1・3・5 のタイトルを使います。規則は `resolveBeatorajaBar*`、描画は `view/beatoraja/select/bars.ts` にあります。
- **一覧のクリック**：`songlist.clickable` のバーをクリックすると、フォルダを開くか、譜面を始めます。ほかのマウスボタンはフォルダを閉じます。ホイールは 1 段ごとにカーソルを 1 つ動かします。オプションのパネルを開いている間は、一覧はどちらの操作も受け付けません。
- **ポインター**：`mouseRect` のある要素は、どの画面でも、ポインターが重なっている間だけ表示します。ポインターが初めて動くまでは、キャンバスの外にあるものとして扱います。
- **選曲画面**：Lua の選曲スキンは、関数が状態を持つので、beatoraja と同じく、画面に戻るたびに読み込み直します。JSON のスキンは、読み込んだものをそのまま使います。
- **読み込み時の状態**：読み込みの途中で play を読む decide と result のスキン（Lua とその `main_state`）には、これから表示する play を渡します（`createBeatorajaDecideLoadState`、`createBeatorajaResultLoadState`）。decide の画面では、play はまだ読み込み中として扱います。

beatoraja と違う描き方をするもの：

- 画像を destination 全体に引き伸ばす beatoraja の 3 つ目の BGA size、FULL に当たる値は、Be-Music にありません。
- base と POOR の画像の透明な部分（アルファチャンネルや `#EXBMP` の透過色）は、Be-Music のほかのスキンと同じく黒く見えます。beatoraja は `#EXBMP` を読まず、アルファチャンネルの透明な部分には後ろのスキンが見えます。`bga` の destination そのものが半透明の場合や、blend を指定している場合は、Be-Music でもスキンが見えます。
- `type` 0 の `.fnt` のテキストで、ブラウザのフォントから補った文字には縁取りがありません。`.fnt` のページには mipmap がないので、元の大きさよりずっと小さく描くフォントは少し粗くなります。
- 判定の文字がない判定の、コンボの数字も描きます。beatoraja は何も描きません。
- BPM のグラフは譜面の時刻 0 から始まります。beatoraja は、最初のノートが早い譜面の前に最大 1 秒を足します。
- コースの result と、リプレイのない result では、オプションでモードが変わっていても、マスの数はスキンの指定のままです。
- クリックすると、クリックしたバーの譜面を始め、カーソルはそこへ滑ります。beatoraja は、カーソルのある譜面を始めます。タッチとペンでは、誤ったタップで play が始まらないように、最初のタップでカーソルを移し、カーソルのあるバーをタップすると開きます。
- 一覧のライバルは譜面ごとに選びます。beatoraja は、一覧全体で 1 人を選びます。
- `songlist` のない選曲画面のスキンでは、曲を選べるように、タイトルだけの簡単な一覧を表示します。
- 一覧にあるフォルダのランプとグラフは、1 フレームに 2,000 譜面ずつ、数フレームに分けて数えます。
- 記録の number 100 は Be-Music の表示用 score です。beatoraja は独自の点数を計算します。

## 互換性の境界

parser は意図的に permissive です。

- 未知の skin type は `'other'` として surface し error にしません。
- JSON の trailing comma (`,]`/`,}`) は parse 前に strip します。
- 整数 key と string key が混在する Lua table は record (string-keyed object) として返します。array vs record の判定は「全 key が 1..N の integer かつ `#t == N`」という厳密 rule で行います。beatoraja がリストとして読む項目では、`loadBeatorajaSkin()` がその record の値をリストに直します。
- `value` / `values` を持たない条件 group (`if` だけ) は silent に drop します (default theme でも no-op です)。

package は beatoraja 本家の `SkinObject` registry を実行しません。
raw skin tree と、その上に PixiJS scene を組むのに必要な helper 群のみを expose します。
