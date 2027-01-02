[English version](./be-music-skin-api.md)

# Be-Music Skin API と画面の仕様

[スキン作成ガイド](./be-music-skin.ja.md)

<details>
<summary>目次</summary>

- [サーフェス](#サーフェス)
- [スキンのメタデータ](#スキンのメタデータ)
- [ステージとレイアウト](#ステージとレイアウト)
  - [縦向きに対応する](#縦向きに対応する)
- [画面](#画面)
  - [ゲームプレイ](#ゲームプレイ)
  - [選曲](#選曲)
  - [リザルト](#リザルト)
  - [決定画面](#決定画面)
- [判定タイミング](#判定タイミング)
- [スキン設定](#スキン設定)
- [譜面の画像](#譜面の画像)
- [SDK ヘルパー](#sdk-ヘルパー)
- [音楽に反応させる](#音楽に反応させる)
- [エフェクトレベル](#エフェクトレベル)

</details>

## サーフェス

- **`draw` が呼ばれるタイミング:**
  - ゲームプレイは、レンダリング直前に 1 フレーム 1 回。
  - 選曲とリザルトは、表示中は毎フレーム。
- **`'2d'` サーフェス:** クリア・スケール済みなので、デザインピクセル（デフォルトステージで 854×480）で描けます。
- **WebGL / WebGPU サーフェス:** 全体をスキンが扱います。`surface.pixelRatio` がデザインピクセルあたりのキャンバスピクセル数です。値が変わったらレンダラーをリサイズしてください。
- **ドットバイドット:** 各キャンバスは画面上でステージが覆うデバイスピクセル数（ビューポート倍率 × `devicePixelRatio`）で確保され、nearest サンプリングで表示されます。描いたピクセルは画面に 1 対 1 で対応します。ただしキャンバスの長辺は 4096 px が上限で、それを超える画面ではそこから拡大表示します。
- **ステージの切り替わり:** `portraitStage` を持つスキンは、画面の表示中（端末を回したとき）に 2 つのステージの間で切り替わることがあります。次の描画は大きさの違うサーフェスで届き、どちらのステージかは `surface.orientation`（`'landscape'` か `'portrait'`）でわかります。組み立てるものはセットアップ時に一度だけでなく、`surface.width` / `surface.height`（またはフレームの `designWidth` / `designHeight`、`layout.stage`）から大きさを決めてください。
- **透過:** キャンバスは BGA 動画の上に合成されます。動画を見せたい場所では BGA の矩形を透明のまま残してください。
- **`contextAttributes`:** `canvas.getContext` にそのまま渡されます。

## スキンのメタデータ

すべてのスキンが次の項目を宣言します。`defineBeMusicSkin` は API バージョン、ID、ラベル、バージョン、作者と URL、`fontLoads`、描画コンテキスト、各画面の `draw`、`decide`、`dom`（`gameplay.drawsOnDOM` には `dom.gameplay` が必要）、`settings` を検証します。規則を満たさない項目があれば、スキンの定義時に例外を投げます。

| フィールド                               | 必須 | ルール                                                                                                                                           |
| ---------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apiVersion`                             | ○    | ビルドに使った SDK の `BE_MUSIC_SKIN_API_VERSION`。プレイヤーは未対応の API リビジョン向けスキンを拒否します。                                   |
| `id`                                     | ○    | 小文字英字・数字・ハイフン（`my-skin`）。ホストが保存するので、リリース間で変えないでください。                                                  |
| `label`                                  | ○    | ピッカーに表示する名前。                                                                                                                         |
| `version`                                | ○    | スキン自体のリリース。セマンティックバージョン（`1.2.0`）。                                                                                      |
| `author`                                 | ○    | `{ name, url? }`。`url` は http(s)。                                                                                                             |
| `description`                            | —    | ピッカー向けの 1〜2 文。                                                                                                                         |
| `homepage`                               | —    | プロジェクトページやリポジトリの http(s) URL。                                                                                                   |
| `license`                                | —    | スキンのコードと素材の SPDX 識別子（`MIT`）。                                                                                                    |
| `fontLoads`                              | ○    | 描画に使う CSS フォント指定（`'400 24px "Anton"'`）。空でも可。                                                                                  |
| `context`                                | ○    | `'2d'`、`'webgl'`、`'webgl2'`、`'webgpu'` のいずれか。                                                                                           |
| `contextAttributes`、`setup`、`teardown` | —    | [サーフェス](#サーフェス)と[フレームワークを使う](./be-music-skin.ja.md#フレームワークを使う)を参照。                                            |
| `stage`                                  | —    | デザインキャンバス。既定は `wideStage`。[ステージとレイアウト](#ステージとレイアウト)を参照。                                                    |
| `portraitStage`                          | —    | 縦長の画面用のデザインキャンバス（`tallStage` など）。[ステージとレイアウト](#ステージとレイアウト)を参照。                                      |
| `narrowStage`                            | —    | 4:3 に近い横長の画面用のゲームプレイのキャンバス（`narrowCabinetStage` など）。[ステージとレイアウト](#ステージとレイアウト)を参照。             |
| `gameplay`、`select`、`result`           | ○    | 各画面の `draw` 関数。[画面](#画面)を参照。                                                                                                      |
| `decide`                                 | —    | 選曲とプレイの間の決定画面。[決定画面](#決定画面)を参照。                                                                                        |
| `settings`                               | —    | プレイヤーが調整できるスキンのオプション。[スキン設定](#スキン設定)を参照。                                                                      |
| `dom`                                    | —    | Canvas の画面の代わりに、または並べて使う DOM の画面。[Canvas と DOM を組み合わせる](./be-music-skin.ja.md#canvas-と-dom-を組み合わせる)を参照。 |

`validateBeMusicSkin(skin)` は、例外を投げずに同じ問題をメッセージの配列で返します。必須のフィールドを書き忘れた素の JavaScript のスキンでも同じです。ホストは追加されたスキンをこれで確かめる（Be-Music Skin のレジストリが確かめます）ので、たとえば `fontLoads` のないスキンのモジュールは、ページを壊さずに理由を添えて拒否されます。

## ステージとレイアウト

- **ステージ:** スキンが描くデザインキャンバスです。`wideStage` は 16:9 のステージ（854×480）で、既定値でもあります。
- **筐体レイアウト:** 組み込みスキンのプレイ画面は `cabinetStage` を使います。`wideStage` の BGA を右の列に置いたステージです。`resolveCabinetLayout(layout)` が標準のレーンのまわりに残りを配置します。レーンの下には鍵盤、ゲージ、スコア、ハイスピードが並びます。9 KEY では、判定ラインより下に出るノートの半分と重ならないように、鍵盤が少し下から始まります。その横がスコアグラフです。右の列にはステージ名の帯、プレイヤーと譜面、BGA、判定パネル、BPM、テンポが入ります。パネルは `layout.playfield.right` に従うので、幅の広い譜面では右の列が狭まります。列が 240 px を下回る 48 KEY では、判定パネルが列の幅いっぱいを使い、その下に BPM とテンポが並びます。それ以外では、判定パネルの横に BPM とテンポを置きます。DP（10 / 14 KEY）は、ステージの `playfield.standard.doublePlayCenterX` でステージの中央に置きます。このときステージ名の帯、譜面、BGA、判定パネルは左の列に、グラフとテンポは右の列に入ります。スコア、共通のゲージ、ハイスピード、BPM はレーンの下に並び、`center`（左右の鍵盤の間）がゲージを示します。独立した 2 人プレイや 2 つ目のプレイフィールドのゴーストは `layout.twoPlayer` を設定します。`cabinetStage` は `twoPlayerSideInset` で中央の BGA を挟んでレーンを分け、`resolveCabinetLayout` は別々のゲージ、スコア、ハイスピードを持つ `secondSide` のパネルを返します。通常の DP は共通のプレイフィールドのままです。中央に寄せた DP の配置は `doublePlay` でわかります。`controls` は、狭いステージ名の帯に入りきらないものを置く、メニューの角の横の帯です。ステージ名の帯は、ホストがメニューのタブを置く右上の角を空けます。横向きの標準レイアウトで使ってください。タッチレイアウトではレーンがステージを占めるので、軽い HUD のままにします。
- **縦向きステージ:** スキンは `portraitStage` も宣言できます。画面が横より縦に長いあいだ描くキャンバスです。組み込みの `tallStage` は 480×854（9:16）で、`wideStage` を横倒しにしたものなので文字の大きさは変わりません。スマートフォンのブラウザの表示領域（ツールバーを除くと 9:16〜9:19.5 程度）では上下にわずかな余白が、3:4 のタブレットでは左右に余白が出ます。ホストは `resolveBeMusicStage(skin, screen, chart?)` でフレームごとにステージを選びます。スキンが縦向きステージを持ち、画面が縦向きならそちらを、それ以外は `stage` を使います。縦向きのプレイフィールドに収まらない譜面のゲームプレイは `stage` のままです。縦向きにするのは 9 レーンまでの SP（5 / 7 KEY、9 KEY、8 鍵以下の generic キーボード）だけで（`supportsPortraitLayout`）、フットペダルの譜面は 7 KEY として扱います。DP（10 / 14 KEY）と鍵盤モード（24 / 48 KEY）は横向きステージを縮小して描きます（プレイヤーはスマートフォンに回転を促します）。`portraitStage` の無いスキンは常に `stage` で描かれます。
- **幅の狭いステージ:** スキンは `narrowStage` も宣言できます。16:9 より 4:3 に近い横長の画面（タブレット）で使うゲームプレイのキャンバスです。`resolveBeMusicStage` は、標準レイアウトのゲームプレイで、画面の縦横比が `NARROW_STAGE_MAX_ASPECT`（1.6、16:10 のすぐ下）未満で、譜面が収まる（`supportsNarrowLayout`: 5 / 7 KEY、9 KEY、汎用鍵盤と、ホストが `twoPlayer` で伝える 2 人プレイ）ときにこれを選びます。左右のレーンを 16:9 のステージの中央に並べる DP（10 / 14 KEY）、24 / 48 KEY、タッチレイアウト、ほかの画面は `stage` のままです。組み込みの `narrowCabinetStage` は、`cabinetStage` のレーン・HUD・高さ 480 px を保った、幅 640〜854 px の可変ステージです（`resolveNarrowCabinetStage(width)`）。`resolveCabinetLayout` は `layout.stage.width` に合わせて、スコアグラフの横の右の列を 240 px まで狭めます。そのため 5 / 7 / 9 KEY では 4:3 までグラフが残ります。レーンの幅が広い鍵盤の譜面で、列が 240 px を下回るときはグラフを省きます。`twoPlayerSideInset` は、LR2 の 4:3 の BATTLE と同じく、2 人プレイのレーンをステージの左右の端に置きます。このとき `resolveCabinetLayout` は、その間の列にステージ名の帯、`controls`、譜面（`doublePlay` が true）、BGA、判定パネル、BPM、テンポを縦に並べます。独自のステージでは、`doublePlaySideInset` で DP のレーンも同じように左右に分けられます。その場合、BPM とテンポは 2P のレーンの下に置きます。組み込みのステージでは使いません。分かれたレーンはモニターをまたがないよう 1 本ずつ描いてください。分かれているかは `isSplitPlayfield(layout.playfield)` でわかります。
- **可変ステージ:** ステージは `resize(size)` を宣言すると、画面に黒帯付きで収まる代わりに画面に追従します。`resolveBeMusicStage` は `resolveFluidStageSize` で寸法を決めます。短辺（組み込みステージなら 480 px）を保ち、長辺を画面の縦横比に合わせ（4:3 なら 640×480、21:9 なら 1138×480）、その寸法で `resize` が返したステージに描きます。配置は固定座標ではなく、そのステージ（`layout.stage`）から決めてください。画面と向きが逆のステージは寸法を変えません。組み込み・LR2・beatoraja のステージは、組み込みの `narrowCabinetStage` を除いて固定で、埋め込みプレビューのステージが可変です。24・48 KEY では、`playfield.standard.keyboard` で左右の端と鍵盤間の隙間をデザイン px で指定できます。`blackWeight` と `wheelWeight` は白鍵の幅を 1 とした黒鍵とホイールの幅です。`viewportAware` を有効にすると、`resize` の第 2 引数で画面の高さ（CSS px）とプレイ種別を受け取れます。縦横比が同じでも、どちらかが変わるとステージを再計算します。[ADR 0021](./adr/0021-fluid-stage.ja.md) を参照。
- **BGA の配置:** `BeMusicStage.resolveBGARect(playfieldRight, playfieldLeft, twoPlayer)` がゲームプレイの BGA の位置を決めます。プレイヤーはそこに動画を合成し、スキンは同じ矩形に枠を描きます。`wideStage` は SP では BGA を大きく取り、幅の広い DP や鍵盤モードの横では縮めます。
- **フレームごとのレイアウト:** ゲームプレイの各フレームには、ホストが解決した `layout`（`BeMusicGameplayLayout`）が付きます。
  - `mode`: `'standard'` または `'touch'`（省略可。無ければ `'standard'`）。下のタッチレイアウトを参照してください。
  - `orientation`: `'landscape'` または `'portrait'`（省略可。無ければ `'landscape'`）。下の縦向きレイアウトを参照してください。
  - `twoPlayer`: 独立した 2 人プレイや、2 つ目のプレイフィールドのゴーストを示す省略可能なフラグです。レイアウトと BGA の解決に渡します。DP のレーンモデルだけでは 2 人プレイを意味しません。
  - `playSide`: プレイヤーが 5 / 7 KEY の譜面を 2P 側で遊ぶとき `'2P'` です（`supportsPlaySide`: 横向きの標準レイアウトで 1 人のとき）。1P 側では省略されます。レーンはステージの右端に立ち、スクラッチはその右です。チャンネルと `side` は 1P のままです。`resolveCabinetLayout` はすべてのパネルを左右反転し、`resolvePlaySideBGARect` は反転した BGA の矩形を返すので、これらから配置するスキンは何もしなくてかまいません。パネルを自分で配置するスキンは `mirrorRect` で反転してください。
  - `stage`: 幅と高さ。
  - `lanes`: 全レーン。チャンネル、種類（`white` / `black` / `scratch`、24 / 48 KEY で各サイドの外側に置くホイールレーンは `wheel-up` / `wheel-down`、フットペダルは `pedal`）、サイド、x、幅を持ち、9 KEY ではボタンの色 `button` も付きます。譜面のプレイバリアント（5 / 7 / 9 / 10 / 14 / 24 / 48 KEY）の全レーンが、譜面で使われないレーンも含めて常に並びます。フットペダルの譜面は 7 KEY の片側として並び、鍵盤をはさんでスクラッチの反対側にペダルのレーンが付きます。ペダルのチャンネルは譜面によって変わるため、チャンネルではなく種類で見分けてください。
  - `playfield`: `left`、`right`、`centerX`、`top`、`judgementY`、`judgeOffsetY`（プレイヤーが判定とコンボを動かした量。ステージのピクセルで、下が正。スキンの表示位置に足します）、`sides`（1P と、DP なら 2P の水平範囲）。
  - `bga`: BGA の矩形。プレイフィールドに余地がなければ `undefined`。
- **クロームの配置:** ジオメトリをハードコードせず、これらの値から配置してください。DP、鍵盤モード、新しいアスペクト比などホスト側のレイアウト変更が、そのままスキンにも反映されます。
- **DP の隙間:** 1P と 2P のバンクは、標準レイアウトでは 60 px（`DX_DP_SIDE_GAP`）、タッチレイアウトでは 24 px（`TOUCH_PLAYFIELD.sideGap`）離れています。どちらの値もハードコードしないでください。`resolveLaneRuns(lanes)` は連続したバンクごとに `{ left, right }` を 1 つ返します。判定ラインやレーングリッドはラン単位で描き、隙間をまたがないようにします。
- **レーン幅:** レーン幅はプレイヤーが決めます。スキンはレーンに色を付けますが、大きさや位置は変えません。
- **ノートの高さ:** `NOTE_HEIGHT_LANE_RATIO` は 0.21 です。`noteHeightForLane(laneWidth)` はレーン幅から高さを決めます。組み込みのプレイフィールドは `resolveNoteHeight(laneWidth, findWhiteLaneWidth(lanes))` を使い、スクラッチと黒鍵のノートも白鍵と同じ高さにします。ロングノートの端と地雷も同じ高さで、ノートは下端を基準に描きます。
- **タッチレイアウト:** タッチ画面では、ホストが `layoutMode: 'touch'`（`resolveGameplayLayout` の入力）でレイアウトを解決することがあります。このときレーンはステージの左マージンから判定集計の列まで広がり（`TOUCH_PLAYFIELD`）、鍵盤はすべて同じ幅（最大 72 px）、スクラッチは鍵盤 1.4 本分、レーンはヘッダー帯の下の y 48 から下部 HUD 帯の上にある y 330 の判定ラインまでで、`bga` は `undefined` です。24 / 48 KEY は標準レイアウトのままです（`supportsTouchLayout`）。`layout` からクロームを配置しているスキンは変更不要です。`layout.mode` はタッチプレイ向けに見た目を変えたいときだけ読んでください。標準レイアウトでレーンの横に置くクローム（BGA の矩形から配置するもの）は、`bga` が `undefined` でも崩れないようにしてください。
- **縦向きレイアウト:** 縦向きステージでは、どちらのモードでもレーンがステージの幅いっぱいに下側を占めます（`PORTRAIT_PLAYFIELD`。480×854 の `tallStage` を基準にステージの大きさへ拡縮）。レーンは y 300 から低い位置の判定ラインまでで、BGA と HUD はその上の帯に置きます（`tallStage` では BGA は 40 px のヘッダー帯の下、左上の 206 px 四方）。`'touch'` は左右 12 px のマージンの間に鍵盤をすべて同じ幅（スクラッチは鍵盤 1.4 本分）で並べ、判定ラインを y 740 に置いて、その下に親指を置く帯を残します。`'standard'` は筐体の鍵盤幅（7 KEY で幅 374 px）を保って中央に置き、判定ラインは y 786 です。`bga` はどちらのモードでも縦向きステージの `resolveBGARect` から来ます。縦向きステージのレーン矩形は `resolvePortraitLaneLayout` で得られます。

### 縦向きに対応する

縦向き対応はオプトインです。Plain（`packages/player-browser/src/skins/plain/`）がその実例です。`index.ts` でオプトインし、`layout.ts` で縦向きの配置をテスト付きの素の関数として求め、各画面のファイルがサーフェスの向きで描き分けています。

```ts
import { defineBeMusicSkin, resolveStageOrientation, tallStage } from '@be-music/player-skin-sdk';

export default defineBeMusicSkin({
  // …メタデータ…
  portraitStage: tallStage, // 画面が縦長のあいだは 480×854
  select: {
    layout: { listX: 322, listTop: 56, listBottomInset: 28, rowHeight: 28 },
    // ホストは縦向きの一覧をこの値で当たり判定する。選択中の曲のカードの下に全幅で置く。
    portraitLayout: { listX: 16, listTop: 304, listBottomInset: 30, rowHeight: 40 },
    draw(surface, frame) {
      // ステージは描画の合間に（端末を回すと）変わるので、毎回確かめる。
      if (resolveStageOrientation(surface) === 'portrait') drawPortraitSelect(surface, frame);
      else drawLandscapeSelect(surface, frame);
    },
  },
  gameplay: {
    draw(surface, frame) {
      drawLanesAndNotes(surface, frame); // どちらの向きでも frame.layout の位置に描く
      // 縦向きではレーンが下側を占めるので、HUD は layout.playfield.top より上の帯に置く。
      if (frame.layout.orientation === 'portrait') drawHudAbove(surface, frame.layout);
      else drawHudAround(surface, frame.layout);
    },
  },
  // result: 縦向きのサーフェスでは横向きのパネルを縦に積む …
});
```

- **変わるもの:** 変わるのはクロームだけです。レーン、ノーツ、判定ライン、BGA の矩形はどちらのステージでも `frame.layout` に配置済みで届くので、Plain は両方を同じコードで描いています。
- **レイアウトから置く:** 縦向きのクロームは `layout.playfield.top` より上の帯、`layout.bga` の横や下に置き、480×854 を決め打ちせず `surface.width` / `surface.height` から大きさを決めてください。そうすれば別の縦向きステージでも動きます。
- **隅と文字:** プレイ画面のヘッダーの上の隅はホストのタッチ操作用に空けておき（Plain は 52 px）、10 デザイン px 未満の文字は使わないでください。スマートフォンでは幅 480 px のステージが 1 デザイン px あたり約 0.8 CSS px で表示されます。
- **横向きは残る:** `portraitStage` の無いスキンは縦向きの画面で縮小されるだけです。また、横向きステージが必要な譜面（DP、24 / 48 KEY）は、スキンが縦向きステージを持っていても `stage` で描かれます。

## 画面

ホストは画面を次の順に表示します。決定画面はスキンが持つ場合だけです。Be-Music player が画面を次へ引き継ぐ方法は [ブラウザプレイヤー — Scene lifecycle](./player-browser-scenes.ja.md#scene-lifecycle) にあります。

```mermaid
flowchart LR
  select["選曲"] -->|"譜面を選ぶ、<br/>skin.decide あり"| decide["決定"]
  select -->|"譜面を選ぶ、<br/>decide なし"| gameplay["ゲームプレイ"]
  decide --> gameplay
  decide -.->|Escape| select
  gameplay --> result["リザルト"]
  result --> select
```

### ゲームプレイ

`gameplay.draw(surface, frame)` は `BeMusicGameplayFrame` を受け取ります。

- `layout`: [ステージとレイアウト](#ステージとレイアウト)を参照。
- `lanes`: 各レーンの矩形（`x`、`w`、`top`、判定ライン位置の `bottom`）、`kind`、`beam`（キービーム強度。押下中は 1、離すと減衰）。`pressedAtMs` / `releasedAtMs` はそのレーンを最後に押した・離したプレイクロック時刻、`holding` と `holdStartedAtMs` はそのレーンでロングノーツを押し続けているかと、その開始時刻です。9 KEY では、`notes` と同じく `button` にそのレーンのボタンの色が入ります。組み込みスキンは、レーンの背景にその色を薄く重ね（`buttonLaneColor`）、ビームもその色で光らせ、判定ラインの下にその色の丸いキーを描きます（`buttonKeyCircle`）。
- `notes`: タップノーツ `{ kind, x, w, y }`。`y` はノーツの下端です。オートプレイやオートスクラッチが叩くノーツには `autoplay` が付きます。LR2 と同じく、まだ打っていないノーツは見逃しと判定されるまで判定ライン上（`y` がレーンの `bottom`）で待ち、早く打ったノーツもその時刻までは渡されます。9 KEY では、`button` にそのノーツのボタンの色が入ります（`'white'` / `'yellow'` / `'green'` / `'blue'` / `'red'`。中央の赤を境に左右対称）。ほかのモードでは付きません。組み込みスキンは、このノーツを平たいバーより背の高い、その色の丸くつやのあるバーで描きます。バーの中心を `y` に合わせ、その位置を示す線を中央に引きます（`resolveButtonNoteHeight`、`buttonNoteBars`。Canvas 2D のスキンでは `fillButtonNote`）。ロングノーツの胴体は、両端のキャップの丸みに沿わせます（`buttonNoteBody`）。
- `longNotes`: ロングノーツ `{ kind, x, w, top, bottom }`。9 KEY では `notes` と同じ `button` も付きます。`top` が終端、`bottom` が始端で、始端の時刻を過ぎると判定ラインに張り付きます。`mode`（`'ln'` / `'cn'` / `'hcn'`）は判定方式、`judgedTail` は終端に判定がないとき `false`（LN と、`mode` が `'hcn'` になる KaleidBeat の HLN）、`backSpinScratch` はバックスピンスクラッチ（スクラッチレーン上のチャージノートで、終端を逆回転で判定する）であること、`releaseTail` は終端を離しで判定すること（それ以外のチャージノート）、`state`（`'pending'` / `'held'` / `'draining'` / `'dropped'` / `'done'`）は進行状態、`autoplay` はオートプレイが処理するかを表します。ヘルチャージノートはゲージを増やしている間 `'held'`、減らしている間（早く離した、または始端を見逃した）`'draining'` になります。レーンを押し直すと `'held'` に戻り、終端が過ぎて初めて `'dropped'` か `'done'` になります。ほかのロングノーツが `'draining'` になることはありません。LR2 と組み込みスキンは、`'dropped'`（始端を見逃した、または早く離した）のロングノーツを消えるまで半透明で描きます。組み込みスキンは種類を色ではなく形で描き分けます。LN の終端キャップは薄く、CN は通常のキャップ、HCN は中心線がジグザグになり（ほかの種類はまっすぐ）、HLN はジグザグに LN と同じ薄い終端キャップ、離しで判定する終端には上に塗りつぶした三角、BSS の終端には中抜きの山形の印が付きます（`resolveLongNoteMarks`、`hellChargeZigzag`、`releaseTriangle`、`backSpinChevron`）。どちらの印も終端に向かって下を指し、黄緑（`TAIL_MARK_COLOR`）に暗い縁（`TAIL_MARK_RIM`）を付けて描くので、ノートにも、押しているレーンで光るキービームにも紛れません。Canvas 2D では `fillTailMark` で描けます。`releaseTriangle` に白鍵レーンの幅（`findWhiteLaneWidth`）を渡すと、組み込みスキンと同じく、どのレーンでも黒鍵の大きさの三角になります。終端で操作の要らないノートには `releaseTail` も `backSpinScratch` も付きません。LN、HLN、終端まで押していればよい `plugout` のスクラッチのチャージノートがこれに当たります。HCN（ヘルチャージの BSS も含む）は状態も表し、色・光の強さ・ジグザグの動きを同時に変えるので、どの状態も色だけには頼りません（`resolveHellChargeLook`）。到達前は紫の HELL カラーで弱く光りジグザグは止まり、押している間はオレンジで明るく脈打ちジグザグが判定ラインへ流れ、減らしている間は赤で暗く明滅しジグザグがレーンを戻る向きに流れ、終わると光が消えます。
- `mines`: 地雷ノーツ `{ kind, x, w, y }`。`y` は下端です。9 KEY では `notes` と同じ `button` も付き、組み込みスキンは地雷も中心を `y` に合わせます。レーンを押したまま判定ラインを通過するか、`beatoraja` 以外の ruleset では判定ラインの手前の GREAT 窓内で押しても地雷が爆発してゲージが減ります（判定にはなりません）。スキンが `gameplay.drawsMines`（後述）を設定したときだけ中身が入ります。
- `freeZones`: FREE ZONE `{ kind, x, w, top, bottom }`。並びは `longNotes` と同じで、スクラッチレーンの区間です。判定しないゾーン（`17` / `27`）も、1 つのノートとして判定するゾーン（KaleidBeat の `SF`〜`SI`）も、それ自体は叩くノートではありません。中のスクラッチノートは `notes` に入るので、ゾーンはその下に描きます。組み込みスキンは両端に線のない、塗りだけの淡い帯を描きます（`FREE_ZONE_LOOK`）。これより古いホストでは渡されません。
- `invisibleNotes`: レーンを押すと鳴るだけで判定されない不可視ノート `{ kind, x, w, y }`。`y` は下端です。9 KEY では `mines` と同じく `button` も付きます。スキンが `gameplay.drawsInvisibleNotes`（後述）を設定したときだけ渡され、プレイヤーが不可視ノートを表示していないときは空です。
- `bombs`: 生きているヒットエフェクト。`elapsedMs`、固定の `seed`、発生させた判定 `judge` を持ちます。
- `measureLines`: 小節線 `{ side, x, w, y }`。横切るレーンランごとに 1 本です。スキンが `gameplay.drawsMeasureLines` を設定したときだけ中身が入ります。
- `bga`: 合成する BGA のレイヤー（`{ videoFile?, base?, layer?, layer2?, poor?, poorActive, poorOverlays?, opacity?, origins?, stacks? }`）。スキンが `gameplay.drawsBGA` を設定したとき以外は `undefined` です。
- `runtime`: HUD の値（下記）。
- `beatPhase`、`nowMs`、`effects`、`audio`。
- `settings` と `chartImage`: [スキン設定](#スキン設定)と[譜面の画像](#譜面の画像)を参照。

負の `#SCROLL` を含む譜面では、まだ先にあるノーツ・地雷・ロングノート・小節線が判定ラインより下（ステージの下端まで）に来ることがあります。プレイヤーはそうした譜面を beatoraja と同じように描くためです。それ以外の譜面ではラインより下に来ません（[ブラウザプレイヤー — ノートの表示範囲](./player-browser.ja.md#ノートの表示範囲)）。その位置に描くか、ライン下に何も描きたくないスキンはレーンの `bottom` で切り取ってください。

`gameplay.bombDurationMs`（既定 300）でヒットエフェクトの寿命を指定します。

#### 自分で描く

既定では、いくつかの要素をプレイヤーがキャンバスの上（または後ろ）に描くので、それらを扱わないスキンでも表示されます。自分で描きたい場合は `gameplay` に対応するフラグを設定します。

| フラグ                | 描画に使うデータ       | 設定しない場合                                                             |
| --------------------- | ---------------------- | -------------------------------------------------------------------------- |
| `drawsMines`          | `frame.mines`          | プレイヤーが黄色の注意縞入りの赤いバーをキャンバスの上に描きます。         |
| `drawsInvisibleNotes` | `frame.invisibleNotes` | プレイヤーが緑のバーをキャンバスの上に描きます。                           |
| `drawsLaneCover`      | `runtime.laneCovers`   | プレイヤーが SUDDEN+ / HIDDEN+ / LIFT のカバーをキャンバスの上に描きます。 |
| `drawsMeasureLines`   | `frame.measureLines`   | プレイヤーが自前の小節線を描きます。                                       |
| `drawsBGA`            | `frame.bga`            | プレイヤーが BGA をキャンバスの後ろ、`layout.bga` の位置に表示します。     |

`drawsLaneCover` を設定しない場合、プレイヤーは不透明なカバーを描き、カバーの内側の端（ノートに面する側）と一緒に動く薄い斜線を入れます。スキンに合わせるには `gameplay.laneCover`（`BeMusicLaneCoverStyle`）を設定します。`color` がカバーの塗り、`stripeColor` と `stripeAlpha` が斜線、`edgeColor`（`edgeAlpha`、既定 1）が内側の端に沿った線です。設定しない場合は、黒地に薄い灰色の斜線です。

どのフラグも既定は `false` で、解禁されるフレームのフィールドは設定するまで空（または `undefined`）のままです。既存のスキンの見た目は変わりません。`drawsBGA` では、`layer` と `layer2` の画像は 07 → 0A の順に描く BMS のレイヤーの慣習どおり純粋な黒が透明になった状態で渡され、`base` と `poor` は黒を残した状態です。通常のアルファブレンドで描き、`poorActive` の間は、`poorOverlays` が `true`（`#POORBGA 1`）なら通常のレイヤーの上に `poor` を描き、それ以外は他の代わりに `poor` を表示してください。`#POORBGA 2` ではミス画像を渡しません。bmson のレイヤー（仕様で黒は不透明のまま）と動画のレイヤーは作者が作ったとおりに渡されます。画像は `ImageBitmap`、動画の BGA なら再生中の `<video>` 要素です。`#BGA` の部分領域は切り出した画像として渡されます（切り出しが終わるまでの最初の 1〜2 フレームは渡されません）。ホストが A1〜A4 の RGB 乗算を画像に適用し、面ごとのアルファを `opacity` で渡します。キー入力連動 A5 SWBGA は、透過色を適用済みの画像として `stacks` の最後に入り、通常面と POOR の上に重なります。スタックの順番で描画してください。透過処理した動画は更新される canvas で渡され、動画全体は BGA 領域を埋め、部分領域は指定位置を保ちます。

`videoFile` は、譜面の `#VIDEOFILE` が指す動画です。`poor` がほかの画像に置き換わるときも含めて、すべての画像より先に描いてください。`videoFile` があるときは、`base` と `poor` の静止画も黒が透明になった状態で渡されるので、下の動画が見えます。`opacity` に `videoFile` の値はありません。`#MOVIE` の動画は `base` として渡されます。

`origins` は BGA 切り出し画像の面別の配置 `{ base?, layer?, layer2?, poor? }` で、各値は256×256キャンバス上のピクセル座標 `{ x, y }` です。指定された面は中央・上端に寄せず、この位置に配置してください。NONSTOP の各 `stack` にも含まれます。標準 Canvas UI は配置を反映します。

`opacity` は `{ base, layer, layer2, poor }` の各面について 0〜1 の値を持ち、省略時はすべて 1 です。NONSTOP の `stacks` は奥から手前の順に各ステージの画像、`poorActive` / `poorOverlays`、`opacity`、クロスフェードの `alpha` を持ちます。各面には Canvas の既存 `globalAlpha × stack.alpha × stack.opacity[面]` を適用してください。最上位の画像は既存スキン向けに優勢なステージを引き続き示しますが、NONSTOP 全体を描くには `stacks` を使います。標準 UI の `paintPlayfieldParts` はこれらを反映します。

`runtime`（`BeMusicGameplayRuntime`）の値:

- **曲とスコア:**
  - `chartTitle`、`chartArtist`、`chartGenre`、`bpm`（再生位置での BPM。テンポ変化に追従）、`hiSpeed`、`floatingHiSpeed`（フローティングハイスピードの間だけ `true`。それ以外では省略）
  - `score`、`exScore`、`exScoreMax`、`combo`、`maxCombo`
  - 判定数（`perfect` 〜 `poor`、`fast`、`slow`）。`poor` はルールセットが表示する数で、LR2 では空 POOR と踏んだ地雷も含みます
  - `judgmentTotals`: 判定数から求めた値で、どのルールセットでも数え方は同じです。`judgedNotes`（判定済みのノーツ数）、`notePoor`（見逃したノーツ数）、`comboBreaks`（BAD と見逃したノーツの数）は空 POOR と踏んだ地雷を除き、`missCount`（BP）は含みます。`emptyPoor` は空 POOR だけの数です。`bad` と `poor` を自分で足さず、この値を使ってください。`resolveRuntimeJudgmentTotals(runtime)` はこの値を返し、ホストが渡していなければ判定数から求めます。`runtime.secondPlayer` は 2P の値を別に持ちます
  - `rank`、`totalNotes`
  - `fullCombo`（ここまでがフルコンボかどうか。分岐のノーツ数が `totalNotes` と違うことのある、`#CONDITIONAL` ブロックを持つ譜面でだけ渡します）
- **ゲージ:** `gauge`、`clearThreshold`、`gaugeLabel`、`gaugeSurvival`
- **判定:** `lastJudge`、`judgeSides`（サイドごとの直近の判定とコンボ）
- **プレイ状態:** `rulesetLabel`（有効な互換ルールセット: `lr2` / `beatoraja` / `dx` / `plugout`。HUD に出す名前は `formatRulesetLabel` で得られ、`dx` は `DX MODE` になります）、`autoplay`、`practice`（プラクティスのプレイ）、`hasBGA`、`loading`（音声デコードや BGA 変換の間は NOW LOADING を表示）、`loadingProgress`（0〜1）、`progressRatio`、`chartMs`、`chartBeat`（再生位置の拍）、`beatPhase`、`nowMs`
- **イベント時刻:** `judgeAtMs`、`impulseAtMs`、`impulseKind`（直近の判定とキー入力。パンチやインパルスの演出用）
- **入力:** `keyBeams`（レーンチャンネルごとのキービームの明るさ、0〜1）と `scratchInputs`（スクラッチのチャンネルごとの、ターンテーブルの `angle`、`direction`、`atMs`）
- **快適性とサウンド:** `effects`、`audio`
- **譜面:** `chart`（プレイ中の `LibraryChart`。レベル、難易度、`#RANK`、`#TOTAL` は `chart.chart.metadata` にあります。`rank` と `total` は `{ value, unit }` の形で、譜面に指定がなければありません）、`minBPM`、`maxBPM`、`mainBPM`（最も多くのノートが置かれた BPM。HS-FIX `AVERAGE` とリプレイが使う値）、`playVariant`（5 / 7 / 9 / 10 / 14 / 24 / 48 KEY）、`laneCount`、`laneChannels`（表示順のレーンチャンネル）
- **タイミング:** `lastJudgeDeltaMs` と `judgeTimings`（タイミング付きの直近 64 判定、古い順）。[判定タイミング](#判定タイミング)を参照。`judgeWindows` はルールセットの判定幅をノーツの種類（`note`、`scratch`、`longNoteEnd`）ごとに ms で表します。プレイ開始時に `#RANK` から決まり、途中の `#EXRANK` の変更は反映されません。`hidesJudgeCounts` はプレイヤーが判定数の表示をオフにしたとき `true` です。判定数、FAST / SLOW の数、タイミングメーターを描かないでください。
- **レーンカバー:** `laneCovers`（サイドごとの `sudden`、`hidden`、`lift`。レーンの高さに対する割合）、`visibleMs`（現在の BPM・ハイスピード・`#SCROLL` × `#SPEED` でノーツが画面に見えている時間。beatoraja と同じく、逆向きのスクロール中や停止中は 0）、`greenNumber`（`visibleMs × 0.6`）
- **曲の経過時間:** `songLengthMs` と `songElapsedMs`。オーディオのクロックで、曲の開始とともに 0 から進み、ポーズ中は止まります。残り時間は `songLengthMs - songElapsedMs` です。`chartMs` は譜面の最初の拍から測り、カウントイン中は負になる点が異なります。
- **1 プレイに 1 度の瞬間:** `failedAtMs`（プレイ中にゲージが尽きた）、`allNotesDoneAtMs`（最後のノーツが判定された）、`outroAtMs`（譜面が終わった）、`gaugeRiseAtMs`（ゲージが初めて上がった）、`gaugeMaxAtMs`（初めて最大に達した）。どれもその瞬間に固定されるプレイクロック時刻で、それまでは `undefined` です。
- **推移:** `scoreHistory` と `gaugeHistory`。リザルト画面が受け取るのと同じサンプルです。ホストが更新中の配列そのものなので、読むだけにして変更しないでください。
- **ペースメーカーと自己ベスト:** `bestEXScore`（このプレイより前のその譜面の自己ベストの EX スコア）と、ホストが決めるペースメーカーの `targetEXScore` と `targetLabel`。この時点でのペースメーカーの EX スコアをホストが知っているとき（リプレイのゴースト）は、`targetPaceEXScore` も渡します。`resolveScorePace(runtime)` はそれぞれを判定済みのノーツの割合に合わせ、ホストがペースメーカーを決めていないときは AAA のラインを使います。`formatScoreDiff` は差を表示します（`+0168`）。
- **NONSTOP の曲情報:** NONSTOP のプレイでは、`chartTitle`、`chartArtist`、`chartGenre` はプレイ中のステージの曲のものです。各ステージが始まると 0.6 秒かけてクロスフェードします。`songInfoFade` は置き換わる前の曲と、クロスフェードの進み具合 `progress`（0〜1）を持ちます。`resolveSongInfoLayers(runtime)` は描く曲情報のレイヤーを奥から順に不透明度付きで返すので、スキンはタイトル部分をレイヤーごとに 1 回ずつ描けば済みます。`songInfoFade` を読まないスキンでは、曲はすぐに切り替わります。
- **ステージとプレイヤー:** `ghostSide`（プレイの隣にリプレイのゴーストを表示しているときの、ゴーストのサイド）、`course`（プレイ中のコースとステージ。`resolveStageLabel` が `1ST STAGE` … `FINAL STAGE`、NONSTOP コースではコース名、単曲では `FREE PLAY`、`practice` を渡すと `PRACTICE PLAY` と名付けます）、`playerName`（サインイン中のプレイヤー）、`random1P`（1P のレーンオプション）、`tempo`（プレイのテンポ。譜面どおりの速さで 1）。`resolveDifficultyName(runtime.chart)` は `#DIFFICULTY` の名前を返します。

runtime のフィールドはすべて省略可能です。ホストが提供できない値は `undefined` になるので、適切な代替表示を用意してください。

### 選曲

- **`select.layout`:** `listX`、`listTop`、`listBottomInset`、`rowHeight`。シーンはこの値で行の当たり判定をするので、描く行と一致させてください。
- **`select.portraitLayout`:** スキンの `portraitStage` での同じ値（省略可。無ければ `layout`）。ステージに合うほうは `resolveBeMusicSelectLayout(select, stage)` で選べます。
- **`select.outroMs`:** 曲決定後のアウトロの長さ。終わるまで `frame.launchAt` を設定したまま描画が続き、その間の入力は無視されます。
- **`select.draw(surface, frame)`** は `BeMusicSelectFrame` を受け取ります。
  - `entries`、`selectedIndex`、`firstVisibleIndex`、`visibleRows`、`focusedChart`（カーソル位置の譜面のバー）、`focusedCourse`
  - `entries` の各要素は `LibraryEntry` です（`@be-music/player-scene-model` の型で、SDK が `LibraryChart`・`LibraryFolder`・`LibraryCourse`・`LibraryCourseStage`・`ChartSourceKind` とともに再 export します）。`{ kind: 'folder', folder }`（譜面フォルダは `folder.charts`、コースフォルダは `folder.courses` を並べます）、`{ kind: 'chart', chart }`（次のランクまでの差など、フォルダがその譜面について示すことがあれば `note` が付くので、行に描きます）、`{ kind: 'course', course }`（`course.stages` の各ステージは、見つかった譜面を `chart` に持ちます）のいずれかです。行の文言は `browseEntryTitle`・`browseEntryCount`・`browseEntryBadge` で、フォーカス中のコースのカードは `describeCourseCard` で得られます。`browseEntryCount` と `describeCourseCard` に `frame.lang` を渡すと、件数をプレイヤーの言語で返します。
  - 以前の SDK からの移行: 譜面のバーの種類は `'song'` から `'chart'` になりました。`entry.song` は `entry.chart`、`folder.songs` は `folder.charts`、`stage.song` は `stage.chart` で読みます。`Browser*` の型の別名は削除しました。`BrowserSongEntry` は `LibraryChart`、`BrowserFolderNode` は `LibraryFolder`、`BrowserCourseEntry` は `LibraryCourse`、`BrowserCourseStage` は `LibraryCourseStage`、`BrowserBrowseEntry` は `LibraryEntry`、`BrowserSongSourceKind` は `ChartSourceKind` です。
  - `listScroll`: リストが後ろのエントリ側へ引かれている量（デザインピクセル、1 行未満）。指でドラッグしている間、スワイプ後に慣性で流れている間、トラックパッドでスクロールしている途中は 0 以外になり、静止時とリストの端では 0 です。行を `selectListRows(frame, rowHeight)` で並べると、リストが指に追随します。各行の小数の `slot`（上端は `listTop + slot * rowHeight`）と、表示範囲の端にかかった行を薄くする `alpha` が得られます。無視したスキンは 1 行ずつスクロールします。
  - `folderLabel`、`folderPath?`（ライブラリのルートから今のフォルダまでのフォルダ名）、`searchQuery`、`searchEditing`（検索ボックスの上のホストの入力欄でプレイヤーが入力中。ボックスは描き、文字は描かない）、`totalCharts`、`hasReadme`（カーソルの譜面に `toggleReadme` で開く README がある。README ボタンはこのときだけ有効にする。README はホストが自分のダイアログで表示する）
  - `actions`: `play`、`autoPlay`、`activateSearch`、`setPlayOption(key, value)`、`updatePlayOptions?(update)`、`cyclePlayOption(key, step?)`（step は 1 か -1、端で折り返し）、`setJudgeRuleset?(ruleset)` と `cycleJudgeRuleset?(step?)`（`judgeRuleset` を参照）、`toggleReadme()`（フォーカス中の曲の `.txt` を開閉）
  - `playOptions`（`BeMusicPlayOptions`: ハイスピード、ランダム、ゲージ、HIDDEN / SUDDEN、レーンカバー、BGA、リストのフィルタなど）と `playOptionChoices`（列挙型・オンオフのオプションで選べるようにする値）。プレイヤーの Options ダイアログと同じように、ホストはあまり使わない値を省くことがあります。今の値は必ず含まれ、`cyclePlayOption` はこの中を順に切り替えます。オプションにない値は無視されます。`hiSpeed` と `shutter` は任意の数値を受け付けて範囲内に丸められ、`cyclePlayOption` では変わりません。数値を増減するときや、互いに関係するオプションを変えるときは `updatePlayOptions` を使います。`update` はクリックした時点のオプションを受け取り、変えるものだけを返します。次のフレームより前の 2 回目のクリックでは、`frame.playOptions` は古い値のままです。これより古いホストには `updatePlayOptions` がありません。
  - `judgeRuleset?`: 今始めるプレイの判定ルールセット（`BeMusicJudgeRuleset`: `{ selected, choices, default }`。どれも `@be-music/player-engine/ruleset` の `RulesetId`）。`actions.setJudgeRuleset` で変えるか、`actions.cycleJudgeRuleset` でクリックした時点の値から順に切り替えます。`choices` にない値は無視されます。これより古いホストにはどれもないので、そのときは操作欄を出さないでください。`formatRulesetLabel` はルールセットの名前を大文字で返します
  - `chartBestRecord(song)`: ホストが遊ぶ判定ルールセットでの、その譜面のプレイヤーのベスト記録（`BeMusicChartBestRecord`。`@be-music/player-engine/records` の `BestRecord`: `{ lamp, exScore?, maxCombo?, missCount?, playCount? }`）。ホストが記録を持たなければ `undefined`。`lamp` は `BeMusicClearLamp`（`@be-music/player-engine/ruleset` の `ClearLamp`）で、悪い順に `NO_PLAY`、`FAILED`、`ASSIST_EASY`、`LIGHT_ASSIST_EASY`、`EASY`、`NORMAL`、`HARD`、`EX_HARD`、`FULL_COMBO`、`PERFECT`、`MAX`。`describeBestRecord(record, chart.totalNotes)` は、選曲カードに出す形を加えます。ランプの名前（`CLEAR_LAMP_LABELS`、CLEAR の見出しの下では `CLEAR_LAMP_SHORT_LABELS`）、スコアレート（`85.40%`。四捨五入せず切り捨て）、DJ ランクです。`resolveClearLampLight(lamp, nowMs, phase?)` は、その時刻のランプの `color`・`alpha`・`flash` を返します。点灯しているランプはどれも白に近づきながら明滅し、FULL COMBO 以上は色相も巡ります。`NO_PLAY` は点灯しません（`alpha` は 0）
  - `courseBestRecord?(course)`: コースバーでのプレイヤーのベスト記録（`BeMusicCourseBestRecord`: `BeMusicChartBestRecord` に、ベストの値で取れる最高のトロフィー `trophy?` を加えたもの）。遊んだことのないコース、ランダムコース、NEW COURSE バーでは `undefined`。これより古いホストにはありません。`describeCourseCard(course, record)` は、コースカードの説明行にベストのランプとトロフィーを加えます
  - `chartScoreboard?(song)`: 同じルールセットで Be-Music Scoreboard が持つ、その譜面の情報（`BeMusicChartScoreboard`: `{ players, clearedPlayers, myRank?, rival? }`。`rival` は比べる相手 1 人で、`{ name, exScore, lamp }`）。譜面に記録がない、まだ問い合わせていない、通信できないなど、分からない間は `undefined`。ホストはカーソルが止まってから周りの譜面を問い合わせるので、リストの表示中に情報が届き、`revision` が進むことがあります。場所はあらかじめ空けておき、届いたときに何も動かさないでください。`describeChartScoreboard(scoreboard, record, lang)` はカードに出す文言を返します。相手の名前、差を付けた相手のスコア（`712 (-12)`）、プレイヤーの順位（`12 位 / 340 人`）、その人たちのうちクリアした割合（`48% がクリア`。10 人未満なら省略）です。これより古いホストにはありません
  - `folderLamps?(folder)`: フォルダの譜面（中のフォルダの分も含む）のうち、プレイヤーが各クリアランプを持つ譜面の数（`BeMusicFolderLamps`: `{ total, playable, lamps }`）。譜面のないフォルダでは `undefined`。`total` は載っている全譜面、`playable` はそのうち遊べる譜面の数で、`lamps` は遊べる譜面だけをランプごとに分けます。これより古いホストにはありません。`folderLampRows(counts)` は、カードに並べる行を返します
  - `danRanks?`: ホストが遊ぶ判定ルールセットでの、プレイヤーが段位を持つキーモードごとの段位。鍵数の少ない順です（`BeMusicDanRank`: `{ keyMode, rank, label }`。`rank` は `@be-music/player-engine/records` の `DanRank`、`label` は段位コースの名前と同じ表記の `七段` など）。GRADE コースをクリアするまでは空です。段位を持たないホストにはありません。`describeDanRanks(ranks)` は 1 行にまとめます（`7K 七段 · 14K 初段`）。[コース — プレイヤーの段位](./course.ja.md#プレイヤーの段位)を参照
  - `pointer`: デザインピクセルでのポインタ位置。なければ `undefined`
  - `settings` と `chartImage`: [スキン設定](#スキン設定)と[譜面の画像](#譜面の画像)を参照
  - `revision`: 選曲の状態（カーソル、フォルダ、検索、リスト内容、プレイオプション、readme の開閉）が変わるたびに増えます。保持型のシーングラフは、これが変わったときだけ作り直せば済みます。
  - 登場やフォーカス移動のトランジション用の `sceneStartedAt`、`cursorChangedAt`
  - `nowMs`、`effects`、`launchAt`、`audio`
  - `lang`（`'en'` か `'ja'`）: 画面の文言を描く言語。これより古いホストにはないので、そのときは英語で描きます。
  - `hit(x, y, w, h, action, cursor?)`: 矩形をそのフレームの間だけクリック可能にし、ポインタが矩形の上にあるかを返します（ホバー表示用）。クリック領域は描画のたびに宣言してください。

### リザルト

`result.draw(surface, frame)` は `BeMusicResultFrame` を受け取ります。

- `result`（`BeMusicResultData`）: スコア、判定数、ゲージとスコアの推移、リプレイ。ホストが提供する場合は、`lamp`（クリアランプ: `FAILED`、クリアしたゲージ、`FULL_COMBO`、`PERFECT`、`MAX`）、`missCount`（BP）、`finalGauge`（ゲージの元の目盛りでの値: `current`、`max`、`border`、`total`）、`assisted`（アシスト系のオプションを使ったか）、`savesScore`（スコアが記録の更新の対象になるか）、`battleMode`、`gaugeType`、`judgeRuleset`、`judgedPoor`（LR2 で、`score.poor` に含まれる空 POOR を除いた POOR の数）、`fast` / `slow`、`judgeTimings`（プレイ中のタイミング付き判定すべて）、`run`（`'single'`、コースのステージなら `'stage'`、ステージを合計した EXPERT / GRADE コース全体なら `'course'`、`'nonstop'`）、`course`（ステージやコースの実行が属するコース）、`courseRun`（コースの実行で遊んだステージ数、トロフィー、BP）も入ります。
- `rankLabel`（名前を言ってはいけないあのゲームの DJ LEVEL）、`ratePercent`。
- `elapsedMs`: シーン開始からの経過。登場演出をスキップした後は `Infinity`。
- `shownMs`: シーン開始からの経過。登場演出の後も進みます。リザルトを表示している間ずっと動くものに使います。
- `nowMs`、`effects`。
- `lang`（`'en'` か `'ja'`）: 画面の文言を描く言語。ないときは英語です。
- `settings` と `chartImage`: [スキン設定](#スキン設定)と[譜面の画像](#譜面の画像)を参照。

`resolveResultCourseCard` はコースの実行のカード（コースとすべてのステージの譜面）を返します。ステージを通常の高さで並べるとカードからはみ出すときは、`resolveResultCourseScroll(overflowPx, frame.shownMs)` がリストを上へスクロールした量（`offsetPx`）と不透明度（`alpha`）を返します。先頭で止まり、最後のステージがいちばん下に来るまでスクロールし、止まってからフェードアウトし、先頭でフェードインして最初に戻ります。組み込みスキンもこのとおりに動きます。

`resolveResultVerdict`（`STAGE CLEAR` / `FAILED`、コースの実行なら `COURSE CLEAR` / `COURSE FAILED`）、`resolveResultLamp`、`resolveResultTrackRows` が、組み込みスキンの表示する見出し、クリアランプ、トラック行を返します。`resolveResultLamp` は結果の `lamp` に表示名を付けます。すべて PGREAT のプレイは、最上位のランプが FULL COMBO である LR2 でも PERFECT と表示します。スコアとゲージからランプを計算し直さないでください。どのオプションがプレイをアシストしたかは、スコアとゲージからは分かりません。`binJudgmentTimings(result.judgeTimings, binMs, rangeMs?)` でタイミングをヒストグラムにできます。

### 決定画面

スキンは、譜面を選んでからプレイが始まるまでの決定画面を追加できます。ホストは `skin.decide` があるときだけこれを表示し、なければそのままプレイに進みます。

- **`decide.durationMs`:** 画面を表示する時間（既定 2000）。プレイヤーは Enter、Space、クリックで先に進み、Escape で選曲に戻れます。
- **`decide.draw(surface, frame)`** は `BeMusicDecideFrame` を受け取ります: `chart`、`playOptions`、画面表示からの `elapsedMs`、`nowMs`、`effects`、`audio`、`settings`、`chartImage`。Be-Music player は現在、この画面の `audio` を `undefined` で渡します。
- **選曲のアウトロからの引き継ぎ:** 決定画面は、選曲画面の決定時のアウトロのすぐ後に同じステージで表示されます。そのためスキンは、最初からやり直さずにアウトロの動きを続けられます。Synesthesia の選曲画面のアウトロは決定時のワープの最初の 210 ms を描き、決定画面は残りを決定からの経過時間で描きます。星の流れの進み具合は選曲画面から受け取ります。`effects` が `'reduced'` のときはフェードを残して動きを止め、`'off'` のときは落ち着いた画面をすぐに出します。

## 判定タイミング

タイミングのずれは符号付きのミリ秒で、エンジンの慣習に従います。**正は遅い（SLOW）、負は早い（FAST）**、0 はジャストです。

- `runtime.lastJudgeDeltaMs` が直近のずれ、`runtime.judgeTimings` が直近 64 件の `{ atMs, deltaMs, judge, channel? }`（古い順）です。
- `result.judgeTimings` にはプレイ中のタイミング付き判定がすべて入ります。
- タイミングを持つのは押下を伴う判定だけです。オートプレイの判定、地雷の爆発、見逃し（押下のない POOR）は含まれません。
- `binJudgmentTimings(timings, binMs = 1, rangeMs?)` は `{ binMs, originMs, counts }` を返します。ビンの境界は `binMs` の倍数に揃います。`rangeMs` を渡すとタイミングにかかわらず `-rangeMs..rangeMs` を覆うので、別のプレイのヒストグラムと並べられます。

## スキン設定

スキンは、配色テーマ、判定文字の位置、演出のオンオフなど、プレイヤーが調整できるオプションを宣言できます。

```ts
settings: [
  {
    kind: 'choice',
    id: 'theme',
    label: 'Theme',
    options: [
      { value: 'neon', label: 'Neon' },
      { value: 'mono', label: 'Mono' },
    ],
    default: 'neon',
  },
  { kind: 'number', id: 'judgeOffset', label: 'Judgment offset', min: -40, max: 40, step: 2, default: 0, unit: 'px' },
  { kind: 'toggle', id: 'glow', label: 'Glow', default: true },
],
```

- **種類:** `choice`（`options` のいずれか）、`number`（`min..max`。省略可能な `step` と、`'px'`・`'ms'`・`'%'` の `unit`）、`toggle`。
- **検査:** `validateBeMusicSkin` がスキーマを検査します。id は重複不可、ラベルは空不可で、`default` は選択肢のいずれか、または範囲内でなければなりません。choice の option 値は重複不可、number の `step` は正の値、`unit` は上の 3 つのいずれかでなければなりません。
- **値:** すべてのフレームが `settings`（id をキーにしたプレイヤーの値）を持ちます。ホストは値をスキンごとに保存し、`resolveBeMusicSkinSettings(skin, stored)` で解決します。欠けている値、古い値、型の違う値は既定値に戻り、数値は範囲内に収められ、スキンが宣言しなくなった id は捨てられます。宣言した id はすべて正しい型で揃っていると考えて構いません。
- **その場での変更:** 画面の表示中にプレイヤーが値を変えることがあります。変更は次のフレームから反映され、選曲画面では `revision` も進みます。最初のフレームの値をキャッシュせず、`frame.settings` を毎フレーム読んでください（そこから導いた値をキャッシュするなら `revision` をキーにします）。
- **Be-Music プレイヤーでは:** ホストは保存した値を built-in のキット（`{ family: 'built-in', skin, settings }`）で渡し、値が変わったら表示中のシーンに `scene.updateKit(kit)` で新しいキットを渡します。プレイヤーは Options ダイアログ にスキーマから「Skin settings」フォルダを作り（`choice` はドロップダウン、`number` は単位を名前に添えたスライダー、`toggle` はチェックボックス）、設定を宣言しないスキンでは隠し、値をスキン id ごとにブラウザへ保存します。

## 譜面の画像

`chartImage(song, kind)` はすべてのフレーム（選曲、決定、ゲームプレイ、リザルト）にあります。譜面の `'stageFile'`、`'banner'`、`'backBMP'`、`'titleImage'` を `ImageBitmap` で返すので、そのまま `drawImage` やテクスチャのアップロードに使えます。

- 画像は遅延読み込みです。デコード中の最初の呼び出しは `undefined` を返し、準備ができると画面が描き直されます（選曲では `revision` が進みます）。
- 曲にその画像がない場合や、ホストが画像を提供しない場合も `undefined` を返すので、必ず代替表示を用意してください。
- ビットマップを close したり transfer したりしないでください。ホストがキャッシュしています。
- ビットマップ（やそこから作ったテクスチャ）をフレームをまたいで保持せず、描くたびに画像を引いてください。ホストが持つ画像の数には上限があり、場所が足りなくなると最も長く使われていない画像を close します。

## SDK ヘルパー

| 分野         | ヘルパー                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ステージ     | `wideStage`、`resolveStageBGARect`、`cabinetStage`、`resolveCabinetBGARect`、`resolveCabinetLayout`、`STAGE_WIDTH`、`STAGE_HEIGHT`、`STAGE_MARGIN`、`STAGE_SIDE_COLUMN`、`STAGE_BGA_BAND`、`tallStage`、`TALL_STAGE_WIDTH`、`TALL_STAGE_HEIGHT`、`TALL_STAGE_BGA`、`resolveBeMusicStage`、`resolveStageOrientation`                                                                                                                              |
| スコアグラフ | `resolveScorePace`、`formatScoreDiff`、`resolveStageLabel`、`resolveDifficultyName`                                                                                                                                                                                                                                                                                                                                                              |
| レイアウト   | `resolveGameplayLayout`、`resolveLaneRuns`、`resolveMilestoneArea`（高さ 480 px のステージを前提にしているため横向きステージ専用）、`MILESTONE_MIN_WIDTH`、`PLAYFIELD`、`resolveGameplayLaneGeometry`、`resolveTouchLaneLayout`、`supportsTouchLayout`、`TOUCH_PLAYFIELD`、`resolvePortraitLaneLayout`、`supportsPortraitLayout`、`PORTRAIT_PLAYFIELD`、`resolveBeMusicSelectLayout`                                                             |
| 判定         | `judgeDisplayWord`（PERFECT は GREAT と表示）、`isFlashingGreat`、`flashingGreatColor`、`FLASHING_GREAT_STEP_MS`、`resolveRuntimeJudgmentTotals`（判定済みのノーツ数、コンボ切れの数、BP）                                                                                                                                                                                                                                                       |
| 演出         | `trackMoments` / `createMomentState` + `updateMoments`（100 コンボごと、クリアライン、フルコンボ、コンボ切れ。runtime に `fullCombo` があれば一緒に渡す。カウントインは `runtime.chartMs` が負かどうかで判定）、`COMBO_MILESTONE`、`COMBO_BREAK_MIN`、`comboTier`、`momentProgress`、`impulse`、`punchScale`、`effectProfile`                                                                                                                    |
| ホールド演出 | `holdSparks`、`holdSeed`（押し続けているロングノートの火花）、`resolveLongNoteMarks`、`isBackSpinScratchLongNote`、`hellChargeZigzag`、`releaseTriangle`、`backSpinChevron`、`fillTailMark`、`TAIL_MARK_COLOR`、`TAIL_MARK_RIM`（形によるロングノートの種類）、`resolveHellChargeLook`（ヘルチャージノートの状態）                                                                                                                               |
| ロード中     | `LOADING_WORD`、`loadingDots(nowMs)`、`LOADING_DOT_MS`                                                                                                                                                                                                                                                                                                                                                                                           |
| 選曲リスト   | `selectListRows`、`browseEntryTitle`、`browseEntryCount`、`browseEntryBadge`、`CHART_AVAILABILITY_LABELS`、`describeChartAvailability`、`describeChartUnavailability`、`COURSE_KIND_LABELS`、`describeCourseCard`、`describeBestRecord`、`resolveClearLampLight`                                                                                                                                                                                 |
| サウンド     | `audioDrive`、`bandAt`、`bandLevel`、`AUDIO_BAND_COUNT`、`SILENT_AUDIO`。[音楽に反応させる](#音楽に反応させる)を参照                                                                                                                                                                                                                                                                                                                             |
| リザルト     | `resolveResultVerdict`、`resolveResultLamp`、`resolveResultTrackRows`                                                                                                                                                                                                                                                                                                                                                                            |
| タイミング   | `binJudgmentTimings`。[判定タイミング](#判定タイミング)を参照                                                                                                                                                                                                                                                                                                                                                                                    |
| 設定         | `resolveBeMusicSkinSettings`、`validateBeMusicSkinSettings`。[スキン設定](#スキン設定)を参照                                                                                                                                                                                                                                                                                                                                                     |
| 曲情報       | `resolveChartRowFacts`、`resolveChartStats`、`resolveChartTags`、`formatChartLength`、`formatBPMRange`、`formatPlayVariantLabel`                                                                                                                                                                                                                                                                                                                 |
| テキスト     | `DEFAULT_TEXT_FONT`、`layoutTabularRun`（等幅数字の配置）                                                                                                                                                                                                                                                                                                                                                                                        |
| モーション   | `easeOutCubic`、`easeOutBack`、`stageProgress`、`rollUpValue`、`hash01`（決定的なゆらぎ）                                                                                                                                                                                                                                                                                                                                                        |
| スキン       | `defineBeMusicSkin`、`validateBeMusicSkin`、`BE_MUSIC_SKIN_API_VERSION`、`isSupportedBeMusicSkinAPIVersion`                                                                                                                                                                                                                                                                                                                                      |
| レーン形状   | player 自身のスキンなしレーン形状: `DX_LANE_WIDTHS`、`DX_DP_SIDE_GAP`、`resolveSkinlessLaneLayout`、`resolveFallbackLaneLayout`、`resolveFallbackPlayfieldSpan`、`usesDXLaneWidths`、`isScratchLaneForVariant`、`shouldPreserveFallbackSideWidth`、`resolveBeMusicLaneKind`、`resolveFixedLaneWidths`、`isCompactGenericVariant`、`resolveLanePlayVariant`、`resolveLaneSide`、`FOOT_PEDAL_LANE_WIDTH`。スキンは通常 `layout.lanes` を読みます。 |

SDK は、フレームやヘルパーが使う型も export しています。たとえば `BeMusicClearLamp`、`BeMusicChartBestRecord`、`BeMusicJudgeWindows`、`BeMusicLaneCover`、`GameplayLayoutMode`、`BeMusicPlayOptionChoices`、`AudioDrive`、`MomentInput` / `MomentState`、`MilestoneArea`、`LaneRun`、`GameplayLaneGeometry`、`PortraitLaneGeometry`、`ChartStats`、`ChartRowFacts`、`ResultLamp`、`ResultTrackRow` です。

## 音楽に反応させる

ゲームプレイと選曲は `audio`（`BeMusicAudioFrame`）を受け取ります。1 フレームに 1 回サンプリングされるライブ解析です。ゲームプレイはミックス全体を、選曲は BGM と譜面プレビューを解析します。ホストに Web Audio がなければ `undefined` です。リザルトのフレームには `audio` がなく、決定画面の `audio` は現在常に `undefined` です。

- **音量:** `level`、`peak`（0..1）、`db`（dBFS）。
- **帯域エネルギー:** `bass`、`mid`、`high`。
- **スペクトラム:** `bands`。約 30 Hz〜14 kHz の対数間隔 16 バンド。
- **オンセット:** `onset` はトランジェントごとに 1 へ跳ね、約 150 ms で減衰します。`onsetAtMs` は直近のオンセットの時刻です。

各バンドと bass / mid / high は、直近数秒に取った範囲の中での位置に正規化されています。そのため、音圧の高いコンプレッションの効いたミックスでも、上に張り付かずヒットの合間に上下します。

使う前に `audioDrive(audio, effects)` を通してください。エフェクトレベルに応じてレベル、帯域ごとのエネルギー、バンド、オンセットをスケールする（`'reduced'` で半分、`'off'` で無音。`db` はそのまま。`onsetAtMs` もそのままですが、`'off'` では `undefined`）ので、プレイヤーの快適性設定に自動で従います。`bandLevel(drive.bands, index, count)` はバンドを任意の本数に再サンプリングし、そのままスペアナに使えます。

反応は読み取れる大きさにしてください。数 % の脈動は 60 fps では見えません。組み込みスキンは bass に応じて形状をおよそ 0.8〜1.6 倍に変えています。

## エフェクトレベル

`effects`（`'full'` / `'reduced'` / `'off'`）はプレイヤーの快適性設定です。

- `'full'`: すべて有効。
- `'reduced'`: 画面揺れや全画面フラッシュなし、パーティクル少なめ。
- `'off'`: 静的なクロームと簡素なヒットフラッシュのみ。

`effectProfile(level)` は、組み込みスキンが使う量に変換します。この設定を必要とするプレイヤーがいるので、必ず尊重してください。
