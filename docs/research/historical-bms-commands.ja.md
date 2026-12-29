# 歴史的な BMS 方言コマンド

[English](./historical-bms-commands.md)

[#837](https://github.com/nulltask/be-music/issues/837) に挙げた歴史的な方言コマンドを、出自・対応プレイヤー・実際の使用状況で分類し、Be-Music での扱いを記録します。[player 仕様](../player-spec.ja.md#一部対応未対応コマンド)の「一部対応・未対応コマンド」表の根拠です。

## 資料

- コマンドの説明・出自・対応一覧：hitkey の [BMS command memo](https://hitkey.nekokan.dyndns.info/cmds.htm)（2026-10-31 時点で本サイトに接続できなかったため、[Web Archive の写し](https://web.archive.org/web/2024/https://hitkey.nekokan.dyndns.info/cmds.htm)で確認）。アンカーは各コマンドの行に示します。
- Be-Music の挙動：`packages/chart-parser/src/core/bms-headers.ts`（`pushHeaderLine`）と `packages/chart-writer/src/bms.ts`。
- 使用状況：手元のテスト用コーパスを行頭で走査しました。対象は **BMS 系 5,344 ファイル（SHA-256 で一意なもの 5,142）** です。#822 の集計で使った BMS Starter Pack と gdbg パッケージ 2022〜2025（2,720 ファイル）に、作家別・イベント別のコレクションを加えています。bmson は対象外です。譜面はコミットしません。

## 現在の parser の挙動

`#SONGxx`（`bms.songText` に保持）、`#EXBPMxx`、`#CHARFILE`（後続対応を参照）と、動画のヘッダー（`bms` に保持する `#VIDEOf/s`・`#VIDEODLY`・`#VIDEOCOLORS`・`#MOVIE`）を除き、以下のコマンドには専用の解析処理がありません。値が空でなければ `pushHeaderLine` の default 分岐に入り、大文字化したコマンド名で `metadata.extras` にそのまま保持されます（`#ExtChr` は `EXTCHR`）。BMS writer は `metadata.extras` をヘッダー行として書き戻すため、BMS と Be-Music JSON の往復で失われません。player・renderer・fingerprint はこれらを参照しません。`#MATERIALS`・`#DIVIDEPROP` は専用の `bms` フィールドを持ちますが、「保持のみ・実行なし」である点は同じです。

## 分類

| コマンド                                                                      | 出自 → 対応（cmds）                                                        | 意味                                                                                                  | コーパスでの使用（ファイル）    | 判断                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `#SONGxx`（[`SONGXX`][s]）                                                    | pomu → pomu2。Sonorous は解析のみ。廃止扱い                                | チャンネル `99` 用 `#TEXTxx` の旧名。同じ番号を両方で定義すると `#TEXTxx` が優先                      | 0 / 5,344                       | 対応済み（[#847](https://github.com/nulltask/be-music/issues/847)）。`#TEXTxx` に定義がない番号を補う。`bms.songText` に保持し、`#SONGxx` のまま書き出す。                                                                                 |
| `#EXBPMxx`（[`EXBPMXX`][e]）                                                  | nanasi → nanasi、pomu2、PMSee-V、Sonorous、BGAEncAdv、TechnicalGroove、HDX | チャンネル `08` 用 `#BPMxx` の完全な別名。`#BPMxx` と `#BPM` を混同する BMSC の不具合を避けるため導入 | 0 / 5,344                       | **実装済み**。時刻に影響し、対応プレイヤーが多く、実装も小さい。parser は `#BPMxx` として保存する（後続対応を参照）。以前は `#EXBPMxx` だけが定義するチャンネル `08` が未定義参照として捨てられていた                                      |
| `#CHARFILE`（[`CHARFILE`][c]）                                                | pomu → pomu2、PMChr-V。Sonorous と TechnicalGroove は解析のみ              | ポップン風キャラクターアニメーション（`.chp`）                                                        | 0 / 5,344                       | `pmchara[]` のキャラクターを持つ beatoraja のプレイスキンで対応（[#848](https://github.com/nulltask/be-music/issues/848)）。後続対応を参照。値は `bms.charFile` に保持                                                                     |
| `#ExtChr`（[`EXTCHR`][x]）                                                    | BM98 → BM98k、DDR（一部）                                                  | BM98 のプレイ画面スプライトを `#BMP` 画像の一部で置き換える。チャンネル `05` で切り替え可能           | **2 / 5,344**（1 作品の SP/DP） | 未対応。スプライト番号は BM98 内部のキャラクターマップを指し、Be-Music・LR2・beatoraja のスキンに対応物がない。2 ファイルともチャンネル `05` は使っていない。未対応のままとする（[#848](https://github.com/nulltask/be-music/issues/848)） |
| `#CDDA`（[`CDDA`][d]）                                                        | DDR → DDR                                                                  | 音楽 CD のトラックを BGM として再生                                                                   | 0 / 5,344                       | 未対応。ブラウザーは音楽 CD を読めず、音源も譜面フォルダーの外にある                                                                                                                                                                       |
| `#VIDEOf/s`（[`VIDEOFPS`][v]）                                                | bemaniaDX → bemaniaDX                                                      | `#VIDEOFILE` の再生フレームレート                                                                     | 0 / 5,344                       | `#VIDEOFILE` とともに**実装済み**（下記を参照）                                                                                                                                                                                            |
| `#VIDEODLY`（[`VIDEODLY`][v]）                                                | bemaniaDX → bemaniaDX                                                      | `#VIDEOFILE` の開始フレーム（遅延）                                                                   | 0 / 5,344                       | 同上、`#VIDEOFILE` とともに**実装済み**                                                                                                                                                                                                    |
| `#VIDEOCOLORS`（[`VIDEOCOLORS`][v]）                                          | bemaniaDX → bemaniaDX                                                      | AVI パレットの色深度                                                                                  | 0 / 5,344                       | `#VIDEOFILE` とともに**実装済み**。デコードした映像を 16・15・8 ビットに減色する。[#849](https://github.com/nulltask/be-music/issues/849) では、出力形式をデコーダーが決めることを理由に見送っていた                                       |
| `#SEEKxx`（[`SEEKXX`][k]）                                                    | LR → LR。LR2 で削除された可能性あり。cmds でも詳細不明                     | チャンネル `05` で現在の動画の再生位置をミリ秒単位で移動                                              | 0 / 5,344（チャンネル `05`：0） | 未対応（[#849](https://github.com/nulltask/be-music/issues/849) で決定）。LR2 beta3 にも beatoraja にもこのコマンドはなく [R] [V]、対象の面、位置が相対か絶対か、BGA の切り替えとの関係を定める一次資料がない                              |
| `MATERIALS`（[`MATERIALS`][m]）                                               | BM98de → BM98de、RDM、bemaniaDX、nanasi 1.00 未満                          | ヘッダーではない。`#WAVxx <folder> file` をプレイヤー実行ファイル横の `Materials` フォルダーから解決  | 0 / 5,344（`<folder>` 参照）    | 未対応。Be-Music には実行ファイル基準の共有フォルダーがなく、譜面は自己完結している必要がある。Be-Music が `bms.materials` に保持する `#MATERIALS` ヘッダーはこの機能ではない                                                              |
| `#MATERIALSBMP` / `#MATERIALSWAV`（[`MATERIALSBMP`][m]、[`MATERIALSWAV`][m]） | nanasi 1.00 未満 → nanasi 1.00 で削除。廃止扱い                            | 全画像／全音声定義の既定 `Materials` サブフォルダー                                                   | 0 / 5,344                       | 未対応。理由は `MATERIALS` と同じ                                                                                                                                                                                                          |
| `#DIVIDEPROP`（[`DIVIDEPROP`][p]）                                            | nanasi 0.98 未満 → 削除。廃止扱い                                          | nanasi の小節分解能                                                                                   | 0 / 5,344                       | 意図的に何もしない。Be-Music はオブジェクト位置を厳密な分数で扱うため、分解能の指定で変わるものがない。`bms.divideProp` に保持                                                                                                             |

走査では `#BASEBPM` も **12 / 5,344** ファイルで見つかりました。これは HS-FIX の基準 BPM として既に実行されており、対応コマンドの表に載せています。

## 後続対応

KaleidBeat 独自の命令（`#CNOBJ`、`#CONDITIONAL`、ポーションやダミーのチャンネルなど）は過去の命令ではなく、現行の拡張です。[KaleidBeat の拡張](./kaleidbeat-extensions.ja.md)を参照してください。

- `#EXBPMxx`（対応済み）：制御構文の別表記と同じく、parser が入力時に `#BPMxx` へ書き換える。そのためファイル順の規則・分岐・fingerprint・書き出しは両者を一つの定義として扱い、同じ番号では後の行が勝つ。`metadata.extras` に保持していた旧 Be-Music JSON は、`#BPMxx` がその番号を定義していなければ `resources.bpm` へ移行する。[フォーマット互換性](../format-compat.ja.md)を参照。
- `#CHARFILE`（対応済み、#848）：値を `bms.charFile` に保持し、`pmchara[]` の destination を持つ beatoraja のプレイスキンがそのキャラクターを描きます。これを定めるリファレンスはありません。LR2 にはこのコマンドがなく [R]、beatoraja と jbms-parser は読まずにスキン側のキャラクターを使い [V]、Sonorous は解析するだけです [V]。そのため、以下は Be-Music の方針です。
  - 意味：pomu2 では、このコマンドでそのキャラクターが曲の担当、つまりプレイヤー自身のキャラクターの相手になります [C] [I]。Be-Music はスキンの 2P 側のキャラクターと、それと同じ source を使う `pmchara[]` をすべて差し替えます。2P 側のキャラクターがないスキンでは、すべての `pmchara[]` に表示します。もう一方の側はスキンのパックのままです。
  - 探し方：pomu2 はキャラクターを自身の `User\Char` フォルダーに置き、譜面はファイル名だけを書きます [C] [I]。Be-Music にそのフォルダーはないので、譜面の隣、譜面のソースのルート、ソース全体から同じファイル名の `.chp`、の順に探します。パスが実在する `.chp` を指さないときは、beatoraja がパックのファイルを探すのと同じく、そのフォルダーの最初の `.chp` を使います [V]。見つからなければスキンはそのままです。
  - ファイル形式とモーション：`.chp` は beatoraja の `PomyuCharaLoader` と同じ読み方をします [V]。Shift_JIS、タブ区切り、ラベルは 36 進、右下 1 ピクセルの色を透過色、`--` は線形補間、プレイ中のモーションはタイマー 900–908 に対応します。`#AutoColorSet`・`#Wait`・`#Data` は beatoraja と同じく無視し、モーション 2・4・5・9・11–13・18 は再生しません。beatoraja が不正な 1 行でファイル全体を捨てる場面では、Be-Music はその行だけを飛ばします。
  - 範囲：beatoraja の JSON と Lua のプレイスキンだけです。Be-Music Skin にはキャラクターの枠がありません。beatoraja の `#DST_PM_CHARA_*` を使う CSV スキンは、スキンが指定したキャラクターのままです。結合した NONSTOP コースでは表示しません。JSON と Lua のスキンでは、スキン自身のキャラクターパックは静止画のままです。
  - 調査対象のコーパス以外では、[`next_stage_ogg.zip`](https://dragonrattiger.neocities.org/pms/pomyu#bof2011-toko) に含まれる PMS 譜面 4 つがすべて `#CHARFILE toko.chp` を指定しています。同梱の `toko.chp` では、`#CharTex` の画像名 `toko.bmp` の末尾に空白があります。Be-Music は画像パスの末尾の空白を取り除いて画像を読み込みます。Chromium で検証用の beatoraja プレイスキンを使い、2P 側に待機・GREAT・BAD のモーションが表示されることを確認しました。

## `#MIDIFILE` と `#VIDEOFILE`（#836）

| コマンド                         | 出自 → 対応（cmds）                                                            | LR2 / beatoraja                        | コーパスでの使用 | 判断                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------- | ---------------- | ------------------------------------------------------------------------------------- |
| `#MIDIFILE`（[`MIDIFILE`][d]）   | BM98 → BM98、BMSV、DDR、RDM、IIDXv、HDX。cmds はハードウェア依存で非推奨とする | 非対応 [C] / 非対応 [V]                | 0 / 5,344        | **実装済み**（[#841](https://github.com/nulltask/be-music/issues/841)）：下記を参照。 |
| `#VIDEOFILE`（[`VIDEOFILE`][f]） | bemaniaDX → bemaniaDX（`#VIDEOf/s`・`#VIDEODLY`・`#VIDEOCOLORS` と併用）       | 非対応。動画は `#BMPxx` で扱う [C] [V] | 0 / 5,344        | **実装済み**（[#842](https://github.com/nulltask/be-music/issues/842)）：下記を参照。 |

LR2 も beatoraja もこれらのコマンドを実行せず、コーパスにも使用例がありません。そのため当初は両方とも見送り、往復で失わないよう値だけを保持していました。現在の `#VIDEOFILE` は、初出の bemaniaDX と同じく、すべての BGA 画像の下で繰り返し再生します。`#VIDEOf/s`・`#VIDEODLY`・`#VIDEOCOLORS` も反映します。静止画のベース画像の代わりに 1 回だけ再生する `#MOVIE`（[`MOVIE`][mv]。DXEmu → DXEmu、IIDXv、HDX）にも対応しています。cmds の記述と Be-Music が決めた挙動は [ADR 0072](../adr/0072-chart-video-headers.ja.md) にあります。

`#MIDIFILE` には、シンセサイザーと音色セットも必要でした。その後、`.bmd` 譜面の合成音を鳴らすために両方を持つようになったので（[ADR 0057](../adr/0057-bmd-synthesis.ja.md)）、プレイヤーと音声レンダラーはこのファイルを BGM として鳴らします。どこから鳴り始めるか、どのテンポに従うか、終わりまで来たらどうなるか、どの音量で鳴るかは cmds に書かれていません。Be-Music が選んだ挙動は [ADR 0069](../adr/0069-midi-file-background-sound.ja.md) にあります。`#WAVxx` のスロットに置いた MIDI ファイルは別の機能で、鳴らしません。

それ以外は未対応のままとし、往復で失わないよう `metadata.extras` に保持するだけで、実行時の意味は持たせません。

[s]: https://hitkey.nekokan.dyndns.info/cmds.htm#SONGXX
[e]: https://hitkey.nekokan.dyndns.info/cmds.htm#EXBPMXX
[c]: https://hitkey.nekokan.dyndns.info/cmds.htm#CHARFILE
[x]: https://hitkey.nekokan.dyndns.info/cmds.htm#EXTCHR
[d]: https://hitkey.nekokan.dyndns.info/cmds.htm#CDDA
[v]: https://hitkey.nekokan.dyndns.info/cmds.htm#VIDEOFPS
[k]: https://hitkey.nekokan.dyndns.info/cmds.htm#SEEKXX
[m]: https://hitkey.nekokan.dyndns.info/cmds.htm#MATERIALS
[p]: https://hitkey.nekokan.dyndns.info/cmds.htm#DIVIDEPROP
[f]: https://hitkey.nekokan.dyndns.info/cmds.htm#VIDEOFILE
[mv]: https://hitkey.nekokan.dyndns.info/cmds.htm#MOVIE
