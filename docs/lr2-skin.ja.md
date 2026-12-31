[English version](./lr2-skin.md)

# LR2 skin 実装メモ

この文書は、現在の `@be-music/skin-lr2` 実装をまとめます。
この package は Lunatic Rave 2 skin file を renderer 非依存の data structure へ parse します。PixiJS rendering は `@be-music/player-browser`、CLI/TUI rendering は `@be-music/player-terminal` の責務です。CLI/TUI は LR2 skin を使用しません。

## 対象範囲

- `@be-music/skin-lr2` は select、decide、play、result、course-result scene の `.lr2skin` CSV file を読み込みます。
- dropped folder や in-memory file map から theme asset を解決します。case-insensitive path、wildcard file reference、TGA / DDS image、DXA archive に対応します。
- skin timing、op condition、source rectangle、destination keyframe、scene 固有の element group を plain TypeScript object として保持します。
- PixiJS object、WebAudio node、browser DOM UI は作成しません。

## シーンモデル

skin kind はスキンの `#INFORMATION` の種類から判定し、宣言がなければ skin path と scene directory から判定します。
play skin は variant ごとにまとめ、browser player が譜面に合う layout を選べるようにします。

- `5`
- `7`
- `9`
- `10`
- `14`
- `7-battle` / `5-battle`（LR2 の BATTLE 用プレイスキン。`#INFORMATION` の種類 12 / 13）
- `fp`（FOOTPEDAL 用のプレイスキン。`#INFORMATION` の種類 19。[KaleidBeat の拡張](./research/kaleidbeat-extensions.ja.md)を参照）

バトルモードは変換後の譜面のスキンで遊びます（バトルモードを渡した `pickLR2PlaySkinVariant`）。5/7KEY 譜面の 2 人プレイ BATTLE は BATTLE 用プレイスキンで（5KEY の BATTLE は LR2 と同じく 7KEY のものを使います）、テーマにない場合は DP スキンで遊びます。D-BATTLE と SP TO DP は倍にした譜面の DP スキン、DP・9KEY 譜面の SP TO DP は統合した譜面の SP スキンです。BATTLE 用プレイスキンは宣言したテーマからだけ読み込み、ほかのキーモードの代わりには使いません。LR2 の 9KEY BATTLE スキン（種類 14）は読み込みません。LR2 に 9KEY の BATTLE はないためです。

LR2 には鍵盤モード用の play skin がないため、`24` / `48` KEY の譜面は `7` / `14` の play skin を借ります（`play-skin.ts` の `PLAY_SKIN_FALLBACKS`）。frame、gauge、judge の画像は skin が、レーンはホストのフォールバック playfield が描きます。

parser は select、decide、play、result、course-result data を 1 つの `LR2Skin` shape に保持します。
consumer は scene に必要な field だけを読みます。

## HD の座標系と素材

ブラウザーの Gameplay は、ノーツ・小節線・BGA・レーンカバー・エフェクトを含むすべてのレイヤーをスキンの設計座標で描き、キャンバス全体を一度だけ画面に合わせて拡縮します。HD スキンを固定の 640×480 のプレイ領域に縮小する処理は不要になります。スクロール距離とリプレイの表示時間にも同じ座標スケールを使います。

`#RESOLUTION,0` / `1` / `2` / `3` は 640×480 / 1280×720 / 1920×1080 / 3840×2160 を指定します。拡張の `#RESOLUTION,width,height` も受け付けます。OpenLR2 が `#INFORMATION` 行から読む大きさ（`#INFORMATION,種別,名前,作者,サムネイル,,幅,高さ`。両方の列が必要で、最小は 640×480）も有効です。両方あれば後の行で決まります。OpenLR2・beatoraja と同じく、どちらも `.lr2skin` 本体に書いたものだけが有効で、`#INCLUDE` した先のファイルの指定は無視します。末尾の高さが空でも番号指定として読み込みます。指定がない場合や無効な場合は、先行する有効な指定がなければ座標から自動判定します。画面全体を覆う描画先（原点に置いた背景・ムービー・フェード）が標準のキャンバスとちょうど同じ大きさなら、それで決まります。画面のずっと外からパネルが滑り込む 640×480 のスキンも、キャンバスを取り違えません。指定も HD 座標もないスキンは 640×480 のままです。`#INFORMATION` のプレイ種別は 0=7KEY、1=5KEY、2=14KEY、3=10KEY、4=9KEY、12=7KEY BATTLE、13=5KEY BATTLE、19=FOOTPEDAL で、読み込み時のキーモード条件にも選択したスキンの種別を反映します。

画像とビットマップフォントは、ディレクトリを含むパスの末尾が最も長く一致する素材を優先します。単独配布の `LITONE4/` フォルダーでも元の `LR2files/Theme/LITONE4/…` 参照を保持でき、Play と Result の同名素材を取り違えません。DXA は引き続き自動展開します。

`#IMAGE,CONTINUE` と `#LR2FONT,CONTINUE` は前の画面の同じ番号の素材を引き継ぎます。`LR2Skin.resources` に有効な画像・フォントの一覧が入り、次の画面の読み込み時に `LoadLR2SkinOptions.resources` に渡せます。テーマローダーは Select → Decide → Play → Result → CourseResult の順に素材を引き継ぎ、プレイスキンの各種別は個別に読み込みます。画面ごとのスキンの組み合わせや種別を変更するアプリは、実際の前画面の素材を `loadSkin` に指定できます。

画面を HD（1280×720）や FHD（1920×1080）にするパッチを当てた LR2 向けのスキンも、パッチ版の LR2 と同じ配置で描きます。このパッチが広げるのは LR2 の画面、ポインターの範囲、readme のスクロール範囲で、スキンの座標、切り出し元、フォントの大きさは画面のピクセルのままです。パッチ版の LR2 には画面サイズが 1 つしかなく、スキンは大きさを宣言しません。キャンバスを自動判定するのはそのためです。読み込み時に決めたキャンバスは、シーンの状態に合わせてスキンを読み直しても（`readLR2SkinForState`）変わりません。変わるのは、その状態で読む行に宣言があるときだけです。

プレイで異なる点が 1 つあります。LR2 のノーツは、画面の大きさにかかわらず 1 ミリ秒に同じピクセル数だけ進みます。そのためパッチ版の LR2 では、同じ HI-SPEED でもノーツが画面を通り抜けるまでの時間が HD で 1.5 倍、FHD で 2.25 倍になります。Be-Music は、画面の高さが 480 ピクセルのときと同じになるように、距離をキャンバスの高さに合わせて拡大します。どの LR2 スキンでも同じ HI-SPEED ならノーツの見える時間が同じで、スキンを替えてもプレイヤーの設定、表示時間、リプレイの表示がそのまま通用します。

提供された LITONE4 (1080p) と WMIX_HD_set_0321 は、それぞれ 1920×1080 と 1280×720 のレイアウトを持ちます。配布ファイル自体はリポジトリに含めません。第三者製スキンのすべての挙動の再現には、各 LR2 命令と実行時機能の対応も必要です。

## スキンの読み込み

LR2 はシーンが始まるたびにスキンを読み込み、`#IF` / `#ELSEIF` の行をそのときの状態で評価します。テーマローダーは、シーンが決まる前に各スキンを一度だけ解析し、行が調べた op をすべて記録します。`readLR2SkinForState(skin, ops)` は、シーンの開始時に立っている op でスキンを読み直します。調べた op の値がどれも読み込み時と同じなら、読み込み済みのスキンをそのまま返します。決定・プレイ・リザルト・選曲のホストは、ビューを作る前にこの方法でスキンを読みます（`view/lr2/scene-skin.ts`）。そのため LR2 と同じく、オプション・譜面・コース・リザルトによって、スキンの要素・時間・画像が決まります。

ブロックが入れ子になっているときは、いちばん内側の `#IF` だけが有効です [V]（OpenLR2 `LR2_skinload.cpp` の `ReadSkin`）。外側のブロックを読まない場合でも、内側の `#IF` が成り立てばその中身を読みます。`#ENDIF` を書かずに `#IF` を並べるスキンは、この動作を前提にしています。

- op を否定した条件（`!160` や -160）は、LR2 では決して成り立ちません。beatoraja は条件を反転します。どちらで読むかは、スキンの[方言](#beatoraja-向けに書かれたスキン)に従います。
- `#CUSTOMFILE` は、既定値が指すファイルを使います。なければ、パターンに合うファイルのうち名前順で最初のものを使います。LR2 と同じく `.txt` は除きます。`RANDOM` は、画面が始まるたびに、合うファイルの中から 1 つを選び直します。
- `#TRANSCOLOR`（LR2 のつづり間違いの名前も含む）は透過色を指定します。既定は緑です。アルファチャンネルを持たない画像にだけ適用します。beatoraja 向けに書かれたスキンには透過色がありません。
- スキンのファイル自体に書かれた `#FLIPSIDE` は、スキンをすべて読み終えてから 2 人の側を入れ替えます。読み込んだ先（`#INCLUDE`）のファイルにある `#FLIPSIDE` は働きません。対象はゲージ、判定、コンボ、ノーツ、線、スクラッチの側と、片方のプレイヤーを表す番号です。LR2 は地雷とオートプレイの画像をもとの位置に残すので、周りのノーツと食い違います。Be-Music はこれらも入れ替えます。

## プレイヤーが選ぶオプション・ファイル・オフセット

スキンが `#CUSTOMOPTION` と `#CUSTOMFILE` で宣言したものは、Be-Music Play の画面で選べます。beatoraja 向けのスキンでは `#CUSTOMOFFSET` も設定できます。使うのは beatoraja のスキンと同じパネルです。選曲画面のパネルには Screen の一覧があり、テーマのどのスキンを設定するかを、選曲、決定、プレイの各レイアウト、リザルト、コースリザルトから選びます。複数の画面で使うファイルは 1 回だけ並びます。プレイ中のパネルは、そのプレイのスキンを設定します。選曲とプレイのスキンの変更はすぐに反映され、決定とリザルトのスキンの変更は次にその画面を開いたときに反映されます。選ぶものがないスキンにはパネルを出しません。

- `readLR2SkinWithConfig` は、プレイヤーの選択（`LR2SkinConfig`）でスキンを読みます。読んだときの選択は `LR2Skin.config` に入ります。アプリケーションは、スキンのファイルごとに、項目の名前で選択を保存します（`localStorage` の `be-music.lr2-skin-config`）。LR2 が保存するのは番号なので、ここだけは同じ名前の項目が 1 つの選択を共有します。
- どの `#CUSTOMFILE` でも、スキンの既定値を表す「(auto)」と `RANDOM` を選べます。`#CUSTOMOPTION` には、LR2 と同じくランダムがありません。
- beatoraja がすべてのプレイスキンに加えるオプションは、`#CUSTOMOPTION_ADDITION_SETTING` に従います。BGA Size、Ghost、Score Graph は Be-Music のプレイオプションで決まり、パネルでは Judge Detail（op 1997-1999）を選べます。

## Destination の制御とプレイ中の表示

LR2 は、種類にかかわらずスキンが宣言した順にすべての要素を描きます。ビューもこの順を守ります。バーとその各部、ゲージ、判定とコンボ、ノーツ、BGA は、どれも画像の間の決まった位置に入ります。描画先の op（`op1`〜`op3`）で表示を切り替えるのは、画像、ボタン、数値、テキスト、バーグラフ、スライダー、マウスオーバーの画像、BGA だけです。判定、ゲージ、線、バーの一覧、リザルトのグラフでは、LR2 は op を読みません。スキンはそこに無関係な値を残していることがあるため、parser が取り除きます。

`blend` 列は DxLib の `DX_BLENDMODE_*` です。0 は不透明（行のアルファを無視）、1 は通常、2 は加算、3 は減算、4 は乗算、5 は描く側からの減算、9 は反転した背景との乗算、10 は色を反転した画像、11 は描く側のアルファによる乗算です。`#SRC_*` に黒か白の特別な画像を指定すると、単色の矩形を描きます。

`filter` 列が 0 の画像は最も近いピクセルの色で、それ以外の値なら周りのピクセルを補間して描きます。どの行の値を使うかは、そのとき有効な行で決まります。ノーツ、地雷、小節線、判定ラインは常に最も近いピクセルの色で描き、ロングノートの BODY は `#DST_NOTE` の値に従います。beatoraja 向けのスキンでは、`filter` を指定した最初の行が要素全体に適用されます。ノーツは最も近いピクセルの色で、線は補間して描きます。システムフォントの文字は、この列の値にかかわらず画面の解像度で描きます。

`#DST_*` の先頭行が、要素全体のループ位置・タイマー・表示条件・ターンテーブルの回転指定を決めます。後続行は形状・色・不透明度を変化させ、制御列に明示的な `0` があっても先頭行の指定をリセットしません。spdframe の導入アニメーションが再実行され、プレイ中にレーン枠や読み込み表示がちらつく問題を防ぎます。

`LR2PlayFrame.judgments` には、各サイドの直前の判定を任意で渡せます。`resolveLR2PlayState` は op 241–246・261–266 を公開し、LITONE4 などの判定色付きレーザーを制御します。ブラウザーのビューはキーオンのタイマー 100–119 とキーオフのタイマー 120–139 を接続し、キーを離すとスキンが定義した消灯アニメーションに切り替えます。小節線はノートのタイミング基準からの指定位置を反映します。始点を見逃したか、途中で離したロングノートは、LR2 と同じく消えるまで半分の不透明度で描きます。7 鍵のスキンで 5 KEYS の譜面を遊ぶときのレーンの位置は、`#SCRATCHSIDE` とスキンの種類で決まります。

ビットマップフォントは TGA・DDS・ブラウザーが扱える画像シートを混在させられます。PNG は共通のバイト列デコーダーで読み込み、拡張子のない Blob URL が原因で読み込みに失敗することを防ぎます。フォントに画像がない文字は、LR2 と同じく `?` で描きます。

要求されたキー構成のスキンがないときは、SP 譜面には SP、DP 譜面には DP のスキンを優先してから反対側のレイアウトを借ります。spdframe は 640×480、WMIX_HD は 1280×720、提供された LITONE4 は 1920×1080 の座標系です。これらの配布物はローカルでの互換性確認に使い、Be-Music には同梱しません。

## beatoraja 向けに書かれたスキン

beatoraja は、LR2 の CSV スキンを独自の命令と列を加えて読みます。beatoraja だけの命令（`#CUSTOMOFFSET`、`#SRC_GROOVEGAUGE_EX`、`#SRC_NOWJUDGE_3P`、`#DST_NOTE2` など）を使うスキンは beatoraja 向けに書かれたものとみなし、`LR2Skin.dialect` を `'beatoraja'` にします。LR2 のスキンとは次の点が違います。

- **条件**: 否定した op は、その op が立っていないときに成り立ちます。スキンを読むときは、プレイヤーが Judge Detail を選んでいなければ op 1997（beatoraja の判定詳細オフ）を立てます。
- **描画先**: blend 0 は行のアルファを反映し、角度は逆向きに回ります。21 列目から後ろは LR2 の 4 つ目の op ではなくオフセットの番号で、書かれたものをすべて適用します。ターンテーブルはオフセット 1 と 2 で回ります。`#CUSTOMOFFSET` は `LR2Skin.customOffsets` に入り、値はプレイヤーが設定します。「All offset」（10）はプレイ画面だけに適用します。
- **カバーと LIFT**: `#SRC_HIDDEN` と `#SRC_LIFT` を、消える線（disappear line）も反映して描きます。LIFT は判定ライン、小節線、ノーツ、ボム、判定、コンボを持ち上げます。カバーの画像がないスキンでは Be-Music の SUDDEN+ / HIDDEN+ のカバーを出しますが、LIFT のカバーは出しません。
- **ノーツ**: ノーツの大きさは `#DST_NOTE` のとおりです。`#DST_NOTE2` があると、見逃したノーツと BAD になったノーツは、遅い側の判定幅が終わるまで判定ラインで止まり、そのあとハイスピード 1 の速さでその `y` まで落ちます。GOOD 以上で叩いたノーツはすぐに消えます。`#DST_NOTE_EXPANSION_RATE` は、拍に合わせてノーツを大きくします。`#SRC_LINE` の番号 2・3 はテンポ、4・5 は STOP、6・7 は時間の線で、時間の線は読み込むだけで描きません。テンポと STOP の線がスキンにないときは、小節線をもとに beatoraja と同じ色で作ります。小節線もなければ Be-Music の印を出します。
- **PMS のキャラクター**: `#SRC_PM_CHARA_*` と `#DST_PM_CHARA_*` を、スキンが指定したキャラクターのフォルダから描きます。JSON のスキンと同じコードを使います。
- **画像の組と数値の範囲**: `#IMAGESET` と `#SRC_IMAGESET` は、ref が選ぶ画像を出します。`#SRC_SLIDER_REFNUMBER` と `#SRC_BARGRAPH_REFNUMBER` は、行に書かれた両端の間に数値の位置を取ります。
- **バーの一覧**: `#SRC_BAR_LABEL` はロングノート・`#RANDOM`・地雷の印、`#SRC_BAR_TROPHY` はコースのトロフィー、`#SRC_BAR_GRAPH` はフォルダのランプやランクの分布です。`#SRC_BAR_TITLE` は beatoraja の番号 0〜10 で読みます。`#SRC_BAR_MY_LAMP` と `#SRC_BAR_LAMP` は、beatoraja 0.9.0 と同じく、片方がなければもう片方を使います。beatoraja 0.8.9 は、その場合にランプを描きません。フォルダのランプは、中でいちばん低い譜面のものです。
- **時間**: `#FINISHMARGIN` のあるスキンでは、プレイは最後のノーツの 5 秒後にその時間を加えた時点で終わります。`#FINISHMARGIN` がなければ LR2 のスキンと同じ時点で終わります（beatoraja はその場合も 5 秒待ちます）。`#JUDGETIMER` は、どの判定までボムを始めるかを決めます。リザルトではグラフのタイマーがすぐに始まります。コースのリザルトか、`#STARTINPUT` の 2 つ目の列が 0 のときは、記録の更新もすぐに出します。`#FLIPSIDE` は BATTLE の種別（12 と 13）だけで働きます。
- **数字**: 数値の桁数に続く 2 列は、ゼロ埋めと桁の間隔です。コンボの数字の組は画像の行ごとに分かれ、左揃えのコンボは中央に揃えます。
- **ゲージ**: `#SRC_GROOVEGAUGE` と `#SRC_GROOVEGAUGE_EX` は、分割数とアニメーションを持ちます。`_EX` の画像には EX-HARD と HAZARD 専用のセルがあります。`#SRC_GAUGECHART_*` は、色分けした背景を持つ beatoraja のゲージグラフをリザルトに描きます。
- **判定**: `#SRC_NOWJUDGE_*` の番号 6 は、ゲージが満タンのときの PERFECT です。9 鍵のスキンは 1 人のプレイヤーに 2 つか 3 つの表示位置を宣言でき、それぞれが受け持つレーンの判定を表示します。位置ごとの判定はタイマー 46・47・247、コンボは 446〜448 で動きます。タイマー 348〜352 は、スコアが A・AA・AAA・自己ベスト・ターゲットを超えると始まります。
- **ボタン**: `#SRC_BUTTON` の `length` 列は画像をその数の状態に分け、各状態の残りのセルは `cycle` でアニメーションします。
- **番号**: beatoraja が知っている数値とボタンは beatoraja の値を使い、残りは LR2 の値を使います。両者で意味が違う番号があるためです（数値 71 は、LR2 では自己ベストの EX スコア、beatoraja のリザルトではそのプレイの EX スコアです）。op は、両者で意味が同じものは LR2 に従います。beatoraja だけにあるものと、両者にあっても beatoraja の点灯条件が違うものは beatoraja に従います。後者は、記録を更新できるプレイかどうか（60〜62）、ランク（200〜207、220〜227、300〜308、340〜347）、ゲージの範囲（230〜240）、レーンカバー（270 と 271）、プレイ前の自己ベスト（320〜335。初回プレイは F ランクの記録を更新した扱いになります）、ターゲット（352〜354）、ランキングとライバル（600〜608、624、625）、CONSTANT を表す 400（LR2 の 401 と 402 は点きません）です。テキストは LR2 を優先します。`view/lr2/dialect-state.ts` が `@be-music/skin-beatoraja` の状態と組み合わせます。decide・play・result 画面では、beatoraja の id と一緒に [bmz-player の id](./beatoraja-skin.ja.md#bmz-player-の-id) も使えます。
- **クリック**: ボタンは、beatoraja が割り当てたオプションの変更、リプレイの再生、スキン設定の表示を行います。ドラッグできるスライダーは、曲の一覧と 3 つの音量です。beatoraja は、スライダーからプレイオプションを変えません。
- **譜面に沿ったグラフ**: `#SRC_NOTECHART(_1P)`（ノーツ、または判定とそのタイミング）、`#SRC_BPMCHART`、`#SRC_TIMING_1P`（判定のずれのメーター）、`#SRC_TIMINGCHART_1P`（ずれの分布）は `LR2Skin.beatorajaCharts` に入ります。グラフの大きさは source の行で決まり、描画先の `y` はグラフの下端です。選曲、プレイ、リザルトの各画面で、beatoraja の画面と同じ renderer が描きます（`view/lr2/dialect-charts.ts`）。beatoraja は選曲画面で `#SRC_NOTECHART`、ほかの画面で `#SRC_NOTECHART_1P` を読みますが、ここではどちらの名前も 3 つの画面で使えます。

## コース

LR2 には、コース全体の結果を出す専用のシーンがあります。`#INFORMATION` の type 15 で、慣例では `CourseResult/` の下に置きます。`loadLR2ThemeSkinsFromFiles` はこれを `courseResultSkin` として読み込み、コース結果用のジングルも読みます。`result` の検索がこのスキンを選ぶことはありません。

LR2 は BGM とシステムサウンドを、各ファイルを名指しするサウンドセット `LR2files/Sound/*.lr2ss` から探します。標準の `lr2.lr2ss` は `#COURSECLEAR` / `#COURSEFAIL` を `Sound/lr2/course_clear.wav` / `course_fail.wav` に割り当てています。`loadLR2ThemeSkinsFromFiles` は、ドロップされたサウンドセット（`lr2.lr2ss` を優先）から選曲 / 決定の BGM、クリア / 失敗 / コースのジングル、カーソル・フォルダ・オプションの音を読みます。`*` のフォルダは `#CUSTOMFILE` の既定値で埋め、名指しされたファイルがなければ別の音声拡張子のものを使います。サウンドセットがないときや、ファイルを名指ししていない（または名指ししたファイルがドロップにない）ときは、`Sound/lr2/` の下をステム名で探し（コースのジングルは `course_clear` か `courseclear`）、選曲 / 決定の BGM は `BGM/` フォルダの下を探します。汎用の `result` のジングルはサウンドセットにコマンドがなく、いつも `Sound/lr2/` から取ります。

LR2 は[シーンが始まるときにスキンを読む](#スキンの読み込み)ので、`#IF` ブロックは遊んでいるコースも条件にできます。コースの op は次のとおりです（OpenLR2 `LR2f.cpp` L5403-L5444）。

| op              | `LR2_OP`                                            | 意味                                                |
| --------------- | --------------------------------------------------- | --------------------------------------------------- |
| 280-288         | `COURSE_STAGE1`-`COURSE_STAGE9`                     | 1〜9 ステージ目を遊んでいて、最後のステージではない |
| 289             | `COURSE_STAGE_FINAL`                                | 最後のステージ                                      |
| 290             | `COURSE`                                            | コース（選択中のバー、または遊んでいるコース）      |
| 291 / 292 / 293 | `COURSE_NONSTOP` / `COURSE_EXPERT` / `COURSE_GRADE` | コースの種類：NONSTOP / EXPERT / GRADE              |

ホストは、渡されたコースに合わせて決定・プレイ・リザルトのスキンを読みます。アプリケーションがコースのステージのために何かをする必要はありません。`LR2ThemeSkins.loadSkin({ kind, playVariant, parseOps })` は、これまでどおりテーマのスキン 1 つを、追加の op を真として解析します（`LoadLR2SkinOptions.parseOps`）。`pickLR2PlaySkinVariant` は、譜面を遊ぶプレイスキンの variant を返します。

コース用スキンが読む値（数値 250-259、テキスト 150-170、104 / 105 のコースのコンボ）はシーンの状態です。[`@be-music/skin-lr2/state`](#シーンの状態) がコースの `CourseView` から求めます。`CourseView` はホストが作り（`@be-music/player-scene-model` の `resolveCourseView`）、`@be-music/player-browser` のシーンに渡します。[コースと段位認定](./player-browser.ja.md#コースと段位認定) を参照してください。

コースの結果で LR2 がコースの記録とターゲットをどう表示するかは、確認できる資料が見つかっていません。そのため、LR2 用のスキンのコースの結果には記録を表示せず（値は 0）、EXPERT / GRADE の結果にはターゲットも表示しません。NONSTOP は 1 回のプレイとして見せるので、ターゲットを表示します。beatoraja 用に書かれた LR2 形式のスキンは、beatoraja と同じく、どのコースの結果にも両方を表示します。

## 番号表

スキンはエンジンの状態を番号で指します。`#DST_*` の行や `#IF` の op、その行が従う `timer`、`#SRC_NUMBER` の `num`、`#SRC_TEXT` の `st`、`#SRC_BUTTON` と `#SRC_SLIDER` の `type`、`#SRC_BAR_BODY` と `#SRC_BAR_LAMP` の番号、実行時に結び付ける画像の `gr` です。`@be-music/skin-lr2/ids` はこれらに種類ごとの表で名前を付け、各項目に意味を、節の見出しにそれを設定・参照する画面を書いています。

| 表                                    | 名前を付けるもの        | 節                                                                                                                                                                          |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LR2_OP`                              | op（`dst_option`）      | 選択中のバー、プレイオプション、読み込みとリプレイ、リザルトの結果、自己ベスト、譜面、プレイ中のランク・ゲージ・判定、コース、リザルトのランク、コースの作成                |
| `LR2_TIMER`                           | `timer`                 | 全シーン、選曲（バーの一覧、パネル、コースの作成、データベース、ランキング）、プレイ（READY、ゲージ、判定、フルコンボ、レーンのタイマー列、リズム、最後のノーツ）、リザルト |
| `LR2_NUM`                             | `#SRC_NUMBER` の `num`  | オプションと時刻、プレイヤーの累計、選択中の譜面、プレイ中のスコア、リザルトの更新前後、コースのステージのレベル                                                            |
| `LR2_TEXT`                            | `#SRC_TEXT` の `st`     | 曲の情報、検索語、スキン、オプションパネルの表示、コース                                                                                                                    |
| `LR2_BUTTON`                          | `#SRC_BUTTON` の `type` | パネル、バーの一覧とプレイ、プレイオプション、コースの作成                                                                                                                  |
| `LR2_SLIDER`                          | `#SRC_SLIDER` の `type` | バーの一覧の位置、ハイスピード、レーンカバー、プレイの進み、スキンの設定、ランキング、イコライザー、音量、エフェクト、ピッチ、OpenLR2 の LIFT                               |
| `LR2_BARGRAPH`                        | `#SRC_BARGRAPH` の種類  | プレイの進み、読み込み、レベル、スコアグラフ、各プレイヤーの判定数、自己ベスト、OpenLR2 の FAST / SLOW の割合                                                               |
| `LR2_BAR_BODY` / `LR2_BAR_BODY_KINDS` | `#SRC_BAR_BODY` の番号  | バーの種類と、解析後の `LR2BarBodyKind`                                                                                                                                     |
| `LR2_BAR_LAMP` / `LR2_BAR_LAMP_KINDS` | `#SRC_BAR_LAMP` の番号  | クリアランプと、解析後の `LR2BarLampKind`。ランプの op 100-105 も同じ順                                                                                                     |
| `LR2_GR`                              | `gr`                    | LR2 が実行時に結び付ける画像（STAGEFILE、BACKBMP、BANNER、スキンのサムネイル、黒、白）                                                                                      |

短い範囲は番号ごとに名前を付けます（コースのステージ 280-289、パネルの op 20-29 とパネルのボタン 1〜9、NONSTOP のつなぎ）。長い範囲は最初の番号だけを持ちます。レーンのタイマー列（`LR2_TIMER.BOMB_1P`、`LN_HOLD_1P`、`KEY_ON_1P`、`KEY_OFF_1P` とその 2P 側）はスクラッチのタイマーで、`LR2_LANE_TIMER_BANK_SIZE` 本のレーンのうち鍵盤 N は `+ N` です。`LR2_OP.COURSE_STAGES_OVER + N`、`COURSE_SONGS_ADDED + N`、`COURSE_STAGE_DIFFICULTY + 10 × i + 難易度` はコースの作成とステージの難易度の op です。

番号は標準スキンの説明と OpenLR2 に従い、両者が食い違うところは `LR2body.exe` に従います。292 が EXPERT、293 が GRADE です（標準スキンの説明は逆です）。op 571 は意図どおりコースを作っている間だけ立てます。バイナリでは 572 に抜け落ち、どちらでも立ちます。

標準スキンの説明ではっきりしないところは、OpenLR2 の `LR2_skinobject.cpp`（`GetOptionFlag_dst`、`SetObjectValue_Num`）と `ProcS_Select` に従います。op 20 はオプションパネルがどれも開いていない間、21-29 はパネル 1〜9 が開いている間に立ちます。op 53 は EXTRA MODE です。数値 102 は判定済みのノーツに対するスコアレート（プレイ中の値）、115 は全ノーツに対するレートです。テキスト 16 / 26 は LR2 の楽曲データベースにある譜面のタグです（`LR2_TEXT.TAG`。beatoraja はここにアーティストとサブアーティストを描きます）。

[#430](https://github.com/nulltask/be-music/issues/430) で確度が低いとした番号も、同じソースと `SaveResult`、`ProcI_Result` で確かめました。

- op 1 はフォルダのバー（LR2 のフォルダ、レベルフォルダ、カスタムフォルダ）で立ちます。op 34 は GHOST がオフのときで、判定が自動のときも立ちます。Be-Music にはゴーストがないので、常に立ちます。op 400-402 はキーコンフィグ画面のページ（7 / 14、9、5 / 10 KEYS）で、その後の画面でもそのまま残ります。op 999 は 900-998 と同じ `#CUSTOMOPTION` の op です。
- 数値 12 は判定タイミング、13 はターゲットのスコアレート、14 / 15 は各サイドのレーンカバーです。OpenLR2 は 295 / 418（レーンの配置を並べた数字）、301（ゲージの `#TOTAL`）、421 / 422（LIFT）を加えています。数値 57-59 は、マスター、キー音、BGM の音量（%）です。数値 212-218 は、LR2 ではインターネットランキングのランプごとの人数で、OpenLR2 ではそのプレイの FAST と SLOW、コンボブレイク、判定済みのノーツの数です（空 POOR と踏んだ地雷は、どちらにも数えません）。人数の隣に割合（211-219 の奇数）も描くスキンにはランキングの値を、ほかのスキンにはプレイの値を渡します（`showsLR2RankingCounts`）。
- op 200-207 は、判定済みのノーツに対する EX スコアのランク（`exscore × 9 / (判定済みノーツ × 2)`）で、最初のノーツが判定されるまではどれも立ちません。
- 数値 38-41 はプレイをまたいだプレイヤーの連続コンボ、その最長、LR2 のトライアルレベル（プレイのミッションの段階）とその一つ下です。92-94 はインターネットランキングの順位、人数、クリア率です。150-153 は、プレイのこの時点での自己ベストとターゲットの EX スコア（LR2 のペースメーカー）と、EX スコアとそれぞれとの差です。
- 数値 109 と 154 は次の DJ ランクまでの差です。EX スコアから、全ノーツに対する次のランクの境界 `floor(ノーツ × 2 × (ランク + 1) / 9)` を引きます。境界に届くまでは負の値で、F は E まで、AAA は満点までを数えます。
- 自己ベストのレート（73、85-89）は整数の百分率で、切り捨てます。
- テキスト 20-29 は LR2 のタグ編集で書き換える欄です。20-28 はリザルト以外のどの画面でも 10-18 を繰り返し、リザルトでは LR2 がテキスト 20 をインターネットランキングのメッセージに使います。テキスト 18 / 28 は `#DIFFICULTY` の番号（0-5）で、op 150-155 がその名前に当たります。テキスト 29 は LR2 の ex レベルで、プレイヤーが楽曲データベースに設定するレベルです。LR2 はテキスト 10-29 を選曲画面で設定し、決定・プレイ・リザルトでもそのまま保ちます。

beatoraja は LR2 互換の番号を LR2 と同じ値で持つので、`@be-music/skin-beatoraja` はそれらを自分の名前のままこの表から取り（`BEATORAJA_OP.FOLDERBAR` は `LR2_OP.FOLDER_BAR`、`TIMER_READY` は `LR2_TIMER.READY`）、beatoraja 独自の番号だけを自分で持ちます。beatoraja にとって別の意味を持つ LR2 の番号もいくつかあり、それは beatoraja 自身の表が名前を付けます。数値 92 はメイン BPM（`BEATORAJA_NUM.MAINBPM`）、op 400 は CONSTANT のオプション（`BEATORAJA_OP.CONSTANT`）で、beatoraja には数値 38-41・93-94 とテキスト 17-29 がありません。parser の解析時の op と `@be-music/player-browser` の LR2 ファミリーのビュー（`view/lr2/`）もこの表を使います。

ここで名前を付けないもの：op 900-999（スキン独自の `#CUSTOMOPTION`）と、`#DST_*` の欄の小さな列挙（`blend`、`center`、`acc`。`skin/lr2/blend.ts` と `skin/lr2/render.ts` が読むところで対応付けます）。

## シーンの状態

`@be-music/skin-lr2/state` は、`@be-music/player-scene-model` のシーンモデル（[シーンモデル](./scene-model.ja.md)）を [番号表](#番号表) に対応付けます。画面ごとに、どの op が立つか、各数値とテキストに何を描くか、各スライダーをどこに置くか（`LR2SceneState`。選曲画面の `LR2SelectState` は各ボタンのどのセルを描くかも返します）、選曲画面とプレイ画面のある瞬間にどのタイマーを始め、どれを止めるか（`LR2TimerUpdate`：始めるタイマーとその開始時刻、止めるタイマー）、そして決定画面とリザルト画面のある瞬間にどのタイマーが動いているか（`resolveLR2DecideTimers`、`resolveLR2ResultTimers`：動いている各タイマーとその開始時刻）とリザルトのグラフをどこまで描くか（`resolveLR2GraphReveal`）を返します。スキンファミリーのビューは、スキンが描く番号をこの状態に問い合わせます。ビューが持つのは、自分で刻むタイマーの番号とレーンの番号だけです。

LR2 は、どの画面でも同じ状態から同じ番号に答えます。そのため、スキンはプレイ画面に自己ベストを、リザルトにオプションの表示を描けます。4 つの画面の状態は、譜面、同じフォルダの譜面、自己ベスト、ライバル、インターネットランキング、オプション、コースの番号を共有します（`LR2SongSceneInput`）。どの入力も省略できます。省略すると、LR2 にそれがないときの値（0、-1、オフのオプション）になります。LR2 が答えない番号は何も描きません。

```mermaid
flowchart LR
  subgraph models["@be-music/player-scene-model"]
    entry["LibraryEntry<br/>PlayOptions"]
    play["PlayState"]
    result["PlayResult"]
    course["CourseView"]
  end
  subgraph state["@be-music/skin-lr2/state"]
    select["resolveLR2SelectState"]
    decide["resolveLR2DecideState"]
    playing["resolveLR2PlayState"]
    results["resolveLR2ResultState"]
    timers["resolveLR2…Timers"]
  end
  ids["LR2SceneState<br/>op · 数値 · テキスト<br/>スライダー"]
  starts["LR2TimerUpdate<br/>タイマー → 開始時刻"]

  entry --> select
  play --> playing
  result --> results
  course --> state
  select --> ids
  decide --> ids
  playing --> ids
  results --> ids
  timers --> starts
```

| 関数                                                        | 受け取るもの                                                                                                                                        | 返すもの                                                                           |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `resolveLR2SelectState`                                     | カーソルの下のバー（`LibraryEntry`）、`PlayOptions`、記録のランプ、開いているパネル、スキンのカスタムオプション、画面の事実                         | op、数値、テキスト、スライダー、ボタンのセル                                       |
| `resolveLR2SelectButton`                                    | `#SRC_BUTTON` の type                                                                                                                               | ボタンが求めること：パネル、ハイスピードの増減、オプションの切り替えや設定、プレイ |
| `resolveLR2SelectTimers`                                    | 画面の表示、カーソルの移動、パネルの開閉、コースの作成の開始と終了                                                                                  | タイマー 0、10-13、15-18、21-29、31-39                                             |
| `pickLR2BarBody`、`resolveLR2BarLevel`、`resolveLR2BarLamp` | 一覧のバー、その譜面、記録のランプ                                                                                                                  | バーに描くボディ、レベル、ランプ                                                   |
| `resolveLR2DecideState`                                     | これから遊ぶ譜面、オプション、記録、コース                                                                                                          | op、数値、テキスト、スライダー、バーグラフ、ボタンのセル                           |
| `resolveLR2PlayState`                                       | プレイの準備（`LR2PlaySetup`：譜面、レーン、特徴、オプション、ゲージ、コース）と 1 フレーム（`LR2PlayFrame`：`PlayState` の表示設定、スコア、時刻） | op、数値、テキスト、スライダー、バーグラフ、ボタンのセル                           |
| `resolveLR2PlayTimers`、`resolveLR2LaneTimer`               | プレイの瞬間（シーンの段階、判定、フルコンボ、ゲージ、レーン、シーク）、レーン                                                                      | タイマー 0、2、3、40-49、142-144、レーンのタイマー列 50-139                        |
| `resolveLR2ResultState`                                     | `PlayResult`、プレイ前の記録、ターゲット、そのコース、遊んだスキンの `#FLIPRESULT`                                                                  | op、数値、テキスト、スライダー、バーグラフ、ボタンのセル                           |
| `resolveLR2CourseOps`、`resolveLR2CourseText` など          | `CourseView`、作成中のコース                                                                                                                        | コースの op・数値・テキスト、コース作成の op・テキスト・ボタン                     |

これらの関数は純粋で決定的です。クロックも DOM もレンダラーも読まず、乱数も引かず、import するのはシーンモデル、エンジンのルール、譜面モデル、番号表、解析したスキンの型だけです。時刻は入力として受け取ります。クロックの数値は `LR2Clock` で、プレイの時刻はフレームで、各タイマーの開始は瞬間の `at` で渡します。`pnpm run check` は `src/state/` に、実行環境に依存しないこととクロックを読まないことの lint 規則を課します。Web ランタイムの LR2 ファミリーのビュー（`view/lr2/`。選曲画面、決定画面、プレイ画面、リザルト画面のもの）がこれらを呼びます。

LR2 のプレイビュー（`@be-music/player-browser` の `view/lr2/play-view.ts`）は、プレイの op、数値、テキスト、スライダー、バーグラフを、フレームごとに `resolveLR2PlayState` で読みます。渡すのはフレームの `PlayState`、スコア、時刻、スコアの表示値、BPM、フレームレートです。プレイのタイマーは、フレームごとのきっかけから `resolveLR2PlayTimers` で始めて止めます。LR2 と同じく、アニメーションが終わってもタイマーは動き続けます。要素が消えるか、残るか、繰り返すかは、スキンの `loop` 列で決まります。

| きっかけ                            | タイマー                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| シーンの開始                        | 0 と 1（`#STARTINPUT` のあと）                                                |
| 読み込みの終わり、譜面の開始        | 40（READY）、41 と 142                                                        |
| プレイの終わり（最後まで、ESC、F5） | 2（`#FADEOUT`）                                                               |
| プレイの失敗（ゲージが尽きた）      | 3（`#CLOSE`）のみ                                                             |
| 片側の判定                          | 46 / 47。判定ごとに始め直す                                                   |
| フルコンボ                          | 48 と 49。2 人プレイの BATTLE ではそのプレイヤーの側だけ                      |
| 全ノーツの判定                      | 1P は 143、2P は 144                                                          |
| ゲージの上昇、100 % への到達        | 42 / 43。44 / 45 は 100 % を下回るまで                                        |
| レーンのボム                        | そのレーンのボムのタイマー（50-69）。プレイフィールドがボムを消すまで         |
| レーンでロングノートを押している間  | そのレーンのホールドのタイマー（70-89）。離したあと、その長さでフェードアウト |

満タンのゲージのタイマー（44 / 45）は、HARD・DEATH・P-ATTACK・G-ATTACK のゲージで始まるプレイでは、開始時から動きます。コースの途中のステージに 100 % 未満で入ったときも同じで、最初の判定で止まります。コースの GROOVE と EASY は、満タンで始まっても動きません。空 POOR はコンボを切らないので、あってもフルコンボのタイマーは始まります。

キーオンの組（100-119）はプレイのセッションのキービームを映します。セッションはどの種類のキービームもチャンネルごとに持ち（`keyBeamStartedAt`、`keyBeamFadeStartedAt`）、LR2 のビューは点いているチャンネルをそれぞれのキーオンのタイマー（`resolveLR2LaneTimer('key-on', …)`）に対応させます。レーンの番号とタイマーの番号は LR2 のビューの中にとどめ、セッションと共有のプレイフィールドはチャンネルで扱います。

バトル系のオプションは、セットアップ（`options.battleMode`、`lr2ExtraMode`、`gauge2P`、レーンの `battleSourceVariant`）と、2 人プレイの BATTLE ではフレームの `secondPlayer`（2P の `PlayState` の表示とスコア）からプレイの状態に届きます。2P は数値 120-136（2P のスコアで読む 1P の 100-116。108 / 128 はそれぞれ相手との EX スコア差）、ランク 210-217、ゲージ範囲 250-260、2P のグルーヴゲージ（インデックス 1。2P がいるときだけ描画）で読みます。1 人のプレイでは、LR2 と同じくターゲットが 2P の代わりになります。数値 108 と 120-136 は、プレイのこの時点でのターゲットを読みます。op 10-13 は LR2 と同じくキーフィルタとバトルモードで点き（10 は DP 系フィルタか D-BATTLE / SP TO DP、11 と 13 は BATTLE、12 はそのどちらか）、EXTRA MODE は 52 の代わりに 53 を点けます。キーモードの op 160-164 は変換後のレーンではなく元の譜面に従います。7KEY 譜面の BATTLE は 7 KEYS を、5/7KEY 譜面の D-BATTLE と SP TO DP はそれに加えて 10 / 14 KEYS を点けます（`resolveLR2PlayKeyModeOps`）。選曲画面ではボタン 56 が BATTLE を OFF・BATTLE・D-BATTLE・SP TO DP の順に切り替え（`LR2_BATTLE_CYCLE`）、テキスト 69 は LR2 の `optionstr.csv` と同じ表記を出します（DP 譜面では COUPLE、そこでの SP TO DP は DP TO SP / 9 TO 7、適用されない場合は DISABLE）。オプションパネルのボタンは、パネルが開いていなくても描きます。パネルを待つのはクリックだけです。ボタンは、どの画面でも自分のオプションのセルを描きます。ボタン 42 / 43 は 1P / 2P のレーンオプションを、LR2 自身の 6 つの値 OFF・MIRROR・RANDOM・S-RANDOM・SCATTER・CONVERGE の順に、クリックした側の半分で切り替えます（`stepLR2LaneOption`、[ADR 0019](./adr/0019-source-qualified-option-values.ja.md)）。ほかの参照元の RANDOM・S-RANDOM・CONVERGE はその名前のセルから次へ進み、それ以外の値は OFF になります。

選曲画面のスライダーはドラッグできます。対象は、曲の一覧（1）、ハイスピード（0.10〜9.90）、オンのときのレーンカバーと LIFT、音量（17-19）です。音量は、オプションダイアログの Master、Key sound、BGM と同じ設定です。トラックのどこを押してもスライダーをつかみ、つまみの中央がポインターの位置に来ます。ポインターがトラックの外に出ても、離すまでつかんだままです（`resolveLR2SliderGrip`、`resolveLR2SliderChange`）。LR2 と同じく、`disable` 列が立っているスライダーはドラッグできません。

プレイオプションのほかに、次のボタンも動きます。値を 1 つずつ変えるボタンは、`plusOnly` かクリックした側の半分で向きが決まります。

| ボタン  | 動作                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 13      | オプションダイアログの、レーンのキーの設定を開きます                                                                                               |
| 14      | [スキンの設定のパネル](#プレイヤーが選ぶオプションファイルオフセット)を開きます                                                                    |
| 19      | 選んでいるリプレイスロットを再生します                                                                                                             |
| 76、77  | ターゲットのレートと、LR2 のターゲットを切り替えます                                                                                               |
| 83      | リプレイスロット 1 の保存ルールを OFF・ALWAYS・HISCORE・CLEAR・FULLCOMBO の順に切り替えます。名前はテキスト 81 が表示します（`stepLR2ReplaySave`） |
| 90      | 譜面をお気に入りにします。LR2 の 3 つ目の状態「無視」はありません                                                                                  |
| 200-209 | `#HELPFILE` のテキストを README のダイアログで開き、タイマー 15 と 16 を動かします。ファイルがなければ何も開きません                               |
| 331     | 両側の LIFT を切り替えます                                                                                                                         |

ライブラリに入ってから 24 時間以内の譜面のタイトルは、`#SRC_BAR_TITLE` の番号 1 で描きます。番号 1 がないスキンでは、LR2 と同じくその譜面のタイトルを描きません。ライバルのスコアがある譜面には、両者のランプ（`#SRC_BAR_MY_LAMP`、`#SRC_BAR_RIVAL_LAMP`）と勝敗の印（`#SRC_BAR_RIVAL`）を描きます。ここでのライバルは、フォルダを開いているライバルか、その譜面の EX スコアが最も高いライバルです。LR2 は、一覧全体で 1 人のライバルを選びます。

検索欄は、キャンバスの大きさにかかわらず、スキンの入力用テキスト（`#SRC_TEXT` の `st` 30）の位置に開きます。それを表示しないスキンでは、アプリケーションの入力欄を画面の下に出します。

自己ベストは、EX スコアが最も高いプレイの判定数とスコア、クリアと失敗の回数、クリアしたときのオプションを持ちます。数値 70 と 77-89、グラフ 40-46、op 118-145 がこれを読みます。Be-Music がこれらを残すようになる前の記録では、EX スコアを更新するまで 0 です。プレイヤーの累計（30-39）は、数え始めてからのプレイだけを含みます。ペースメーカー（150-153、グラフ 12-15）は、リプレイスロットに自己ベストのプレイがあればその途中経過どおりに、なければ一定の割合で進みます。LR2 では、ゴーストがなければ 0 です。

Scoreboard にログインしている間は、ランキングとライバルの値が入ります。数値 92-95・179-182・200・218-220・271-274・293、タイマー 177、op 50 / 51・334・600-608・610-616・624 / 625、テキスト 1 です。テキスト 20 には、送信への Scoreboard の返事がプレイヤーの言語で入ります。ログインしていなければ、ランキングはオフラインとして扱います。

判定タイミングの自動調整（[プレイオプション](play-options.ja.md#判定タイミングと自動調整)を参照）は LR2 の選曲画面のパネルに従います。ボタン 74 が判定タイミングを 1 ms ずつ、`plusOnly` かクリックした側の半分で上下させ、±99 ms で止めます（`stepLR2JudgeTiming`。自動調整でこの範囲を越えた値は、範囲に戻る向きにだけ動きます）。ボタン 75 が OFF・ON・SILENT を順に切り替え（`LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE`。beatoraja の方式からは OFF に戻ります）、テキスト 80 が OFF・ON・SILENT と表示し（beatoraja の方式は OFF）、数値 12 が判定タイミングをミリ秒で、選曲画面と、自動調整で動くプレイ中に（フレームの `judgeTimingMs`）表示します。SILENT ではプレイ画面に LR2 と同じく NOWJUDGE / NOWCOMBO を描きません。LR2 が SILENT でも点ける GHOST の op 34 は、Be-Music にゴーストがないため常に点いています。

リザルト画面の進行は、スキン自身の時間に従います。`#STARTINPUT` で入力を受け付け、スキンのグラフの行が指定した時間でグラフを描きます（タイマー 150 と 151）。キーを押すと描画を飛ばし、もう一度押すと記録の更新を表示し（タイマー 152）、そのあとフェードアウトします（`#FADEOUT`、タイマー 2）。ゲージとスコアのグラフは、スキンのセルを描画範囲に沿って並べて描きます。ゲージのグラフは、クリアの境界で 2 つの画像に分かれます。プレイスキンの `#FLIPRESULT` は 2 人のプレイヤーを入れ替えます。リザルトのスキンに `#DISABLEFLIP` があれば入れ替えません。

## 解析済み directive

実装済み directive:

- `#INFORMATION`, `#ENDOFHEADER`
- `#INCLUDE`
- `#IMAGE`
- `#LR2FONT`
- `#FONT`
- `#CUSTOMOPTION`
- `#CUSTOMFILE`
- `#SETOPTION`
- `#STRETCH`
- `#SCRATCHSIDE`, `#NOBGA`, `#CUSTOMFOLDER`
- `#STARTINPUT`, `#SCENETIME`
- `#LOADSTART`
- `#PLAYSTART`
- `#CLOSE`
- `#RELOADBANNER`
- `#RESOLUTION`, `#TRANSCOLOR`, `#FADEOUT`, `#SKIP`, `#LOADEND`
- `#HELPFILE`
- `#FLIPSIDE`, `#FLIPRESULT`, `#DISABLEFLIP`
- `#IF`, `#ELSEIF`, `#ELSE`, `#ENDIF`

実装済み element family:

- `#SRC_IMAGE` / `#DST_IMAGE` による image element
- number、text、slider、bargraph、button、mouse cursor element
- play scene の BGA、groove gauge、judge line、measure line、judge/combo effect、key-on effect、LN hold effect、bomb
- play scene のノート画像: `#SRC_NOTE`、`#SRC_LN_START` / `#SRC_LN_BODY` / `#SRC_LN_END`、`#SRC_MINE` と、そのオートプレイ用 `#SRC_AUTO_*`（オートスクラッチのレーンに描きます。2P 側も同じです）
- KaleidBeat のノート画像: CN / HCN / HLN の各部、ロングノートの BODY の状態別の画像、`#SRC_POTION` / `#DST_POTION`（[KaleidBeat の拡張](./research/kaleidbeat-extensions.ja.md#スキンのノート画像)）
- `#SRC_README` / `#DST_README` と `#SRC_ONMOUSE` / `#DST_ONMOUSE` element
- select scene の bar body、title、level、lamp、my lamp、rival / rival lamp、rank、flash、cursor、click target
- result scene の gauge chart と score chart
- 共通の要素に beatoraja が加えたもの: `#SRC_GROOVEGAUGE_EX`、`#SRC_NOWJUDGE_3P` / `#SRC_NOWCOMBO_3P`
- beatoraja の譜面に沿ったグラフ: `#SRC_NOTECHART`、`#SRC_NOTECHART_1P`、`#SRC_BPMCHART`、`#SRC_TIMING_1P`、`#SRC_TIMINGCHART_1P`
- beatoraja のカバー、画像の組、数値の範囲、バーのラベル・トロフィー・グラフ、見逃したノーツと拍で大きくなるノーツ、PMS のキャラクター（[beatoraja 向けに書かれたスキン](#beatoraja-向けに書かれたスキン)）
- `STAGEFILE`、`BACKBMP`、`BANNER`、skin thumbnail、black、white の LR2 special graphic

## アセット解決

`loadLR2SkinFromSourceFiles()` は source file collection を受け取り、現在の skin file から相対 path を解決します。
resolver は LR2 風の path separator を normalize し、実際の LR2 theme でよくある path casing の揺れに備えて case-insensitive lookup を行います。

resolver は LR2 theme が使う wildcard asset reference も扱います（[`#CUSTOMFILE` が選ぶファイル](#スキンの読み込み)）。
asset が DXA archive 内にある場合、DXA reader が archive entry を同じ lookup path へ露出します。テーマの読み込みでは一覧だけを作り、entry はシーンが読むとき（`readLR2FileBytes`）に展開します。1 回のプレイで使う量の何倍もの素材を収めたテーマがあるためです（LITONE4 はアーカイブが 380 MB、展開すると 1.6 GB）。
TGA image は `tga.ts`、DDS image は `dds.ts` でデコードします（ブラウザは DDS をデコードできないため、browser player がこれを `.dds` のデコーダとして登録します）。bitmap font は `#LR2FONT` declaration を元に `font.ts` で準備します。

## Browser player での利用

`@be-music/player-browser` は次のファミリーのビューで parsed skin model を使用します。

- `view/lr2/select-view.ts`（`select-bars.ts` とともに）
- `view/lr2/decide-view.ts`
- `view/lr2/play-view.ts`（`play-setup.ts`、`play-elements.ts`、`play-timers.ts`、`play-turntable.ts`、`play-hud.ts` とともに）
- `view/lr2/result-view.ts`

`skin/lr2/` の共有コードは、destination keyframe（`keyframes.ts`）と op による表示の有無（`scene-render.ts`）を評価し、source cell、number、slider、bargraph（`render.ts`）と text（`skin-text.ts`）を `LR2DrawSlice`（`draw-slice.ts`）に描きます。`LR2DrawSlice` はスキンの描画順を守り、前のフレームのスプライトを使い回します。
ビューは [シーンの状態を求める関数](#シーンの状態) を通して op を立て、タイマーを始め、数値・テキスト・ボタン・スライダーを解決します。
browser player は song metadata、current judge、combo、gauge、score、BGA texture、play option、result history などの runtime value を parsed skin element へ結び付けます。

## 互換性の境界

parser は意図的に permissive です。
有用な object を作れない malformed element line は skip し、skin の残りは読み込み続けます。
これは、壊れた任意 asset 1 つで browser player 全体を止めないための LR2 theme loading 向け方針です。

検証済みとして扱うのは Lunatic Rave 2 default skin set のみです。
他の LR2 skin も読み込み自体は可能ですが、細かな layout 差、未実装の animation detail、未対応の button behavior が残る場合があります。

標準スキンの説明と OpenLR2 が食い違うところや、説明に書かれていないところは、OpenLR2 に従います。不自然に見えても、次の挙動は意図して残しています。

- GROOVE と EASY 以外のゲージは、すべて赤いゲージとして扱います（op 42-45）。op 46 は常に立ちます。
- ゲージの数値と目盛りは 2 % 刻みです。
- 空 POOR も POOR に数えます（数値 114 と 177、グラフ 24、op 332）。
- 値のないバーグラフは何も描きません。
- テキスト 1 はターゲットの名前で、なければ `NO TARGET` です。
- 難易度のわからない譜面では op 150 を立てます。

## 既知の未対応

- parser は LR2 の全 directive と全 `button_type` を実装しているわけではありません。次のボタンは、当てはまる設定や画面がないので何もしません。18（タグ編集）、20-33（エフェクト、イコライザー、ピッチ、音量の切り替え）、71（ゴーストの位置）、80-82（画面モード、色数、垂直同期）、100-157（キーコンフィグ）、170-191 と 220-229（スキン選択）、210（ランキングのページ）です。
- beatoraja 向けのスキンでは、画像のアニメーションを LR2 と同じく最初の行の時刻から始めます。beatoraja はこの時刻を差し引きません。`#SAMPLEBMS`、キーコンフィグのパネル、プラクティスの時間の線に当たるものはありません。1 以外の `#JUDGETIMER` では、CRAZY DARK2 でボムを消す動作を反映しません。
- system font rendering は browser renderer 側の責務です。`@be-music/skin-lr2` は宣言された font metadata だけを保持します。
- PixiJS texture upload、video BGA playback、WebAudio system sound、DOM text input overlay など renderer 固有の挙動はこの package の外にあります。
- プレイ画面のスライダーと、ランキング（8）、スキン選択（7）、イコライザー（10-16）、エフェクト（20-26）のスライダーはドラッグできません。
- LR2 でプレイヤーが設定する判定の表示位置（縦横のピクセル数）は反映しません。Be-Music のオプションで判定の位置が変わるのは、内蔵のスキンだけです。
- `#SRC_BAR_RANK` は parse しますが描きません。LR2 がこれを描くのはランキングの一覧だけです。README のダイアログは自分でスクロールするので、`#TEXTMERGIN` は何も変えません。
- シーンの状態が LR2（OpenLR2）とまだ違うところ。どれも Be-Music にまだないデータや画面が要ります。
  - トライアルがないので、トライアルレベル（数値 40 / 41）は 0 です。
  - Scoreboard から届く情報には、FULL COMBO 以外のランプごとの人数（210-217）、プレイの総数（201）、ランキングの更新日時（294）と、ライバルのスコア・コンボ・BP・プレイ回数・判定数・順位（270、275-289、292）がありません。これらは 0 です。
  - イコライザー、エフェクト、ピッチはありません。スライダー、数値、ボタンはオフの値になります。
  - テキスト 29 は、LR2 がデータベースに保つ ex レベルの代わりに、INSANE の譜面のプレイレベルを読みます。
  - オンラインの一覧にある譜面は、ノーツ数や BPM がわからないことがあります。LR2 にはない状態なので、その数値は描きません（`isLR2CatalogGap`）。
  - リザルト画面の op 400-402 は譜面のキーモードに従い、ほかの画面では立てません。そのページに従えるキーコンフィグ画面がありません。
