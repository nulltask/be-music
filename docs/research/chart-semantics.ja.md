[English](./chart-semantics.md)

# 譜面の互換性評価

ロングノートの変更を取り込んだ `7d7fbc5d7` を比較の基準とします。各行の評価は、その行に記載した動作だけが対象です。Level 0〜5 は順に、非対応、構文対応、データ保持、演奏対応、仕様準拠、原典プレイヤーとの比較検証済みを表します。根拠が足りない項目は Unknown としました。今回は同梱マニュアル、公開コード、自作譜面で検証しました。macOS 版の更新用アーカイブからマニュアルを取得しましたが、比較用のプレイ環境や判定記録は用意できておらず、原典プレイヤーでの比較は未実施です。

## 調査資料

[KaleidBeat 1.0.4](https://github.com/curecoma/KaleidBeat-releases/releases/tag/v1.0.4) の `documents/format-header.html`、`format-channel.html`、`format-bmd.html`、`import.html` を参照しました。各命令の詳細と実装上の判断は[拡張仕様の調査記録](./kaleidbeat-extensions.ja.md)にまとめています。4K・6K は [Qwilight 6d3887f](https://github.com/thenist/Qwilight/blob/6d3887f6688a1f97c1fbe2bffd28feaedc9920b6/Qwilight/Compiler/BMSCompiler.cs#L1060-L1156) に従いました。処理順と [UE 形式の鍵盤テスト](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/crates/bmz-chart/src/import/bms_rs_adapter/tests.rs#L310-L415) は [bmz-player 568875e](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/docs/kaleid.md) を補助資料としました。

| 対象                             | 改修前 → 現在           | 根拠と採用した動作                                                                                                            | テストと制約                                                                                                                                                                            |
| -------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BMS・bmson の動的分岐            | 3 → 3                   | KaleidBeat のヘッダー仕様に従い指定位置で評価。同時刻の押下は分岐確定後に処理。                                               | `conditional-play.test.ts`、`player-conditional.test.ts`、`long-note-kinds.test.ts`。早押し済みのノートと入れ子の分岐は要比較。                                                         |
| 分岐音声                         | 3 → 3                   | bmz-player に従い、分岐が未確定ならその位置で BGM と AUTO のキー音の予約を保留。                                              | `conditional-audio.test.ts` で先行予約を 0、50、250 ms に変え、2 秒時点の BGM とキー音を各 1 件確認。模擬時計は 60 Hz なので予約処理に 1 フレームの遅れを許容。実機の発音遅延は未測定。 |
| 分岐後の時間構造と演出           | Unknown → 3（部分対応） | 前の分岐から持ち越す BPM・STOP を後続の共通ノート、発音、拍位置に反映。                                                       | `conditional-audio.test.ts`。スクロール、BGA、beatoraja のガイド切り替えもテスト。小節長が半分・2 倍になるケースも確認。                                                                |
| NONSTOP の FREE ZONE             | 0 → 3                   | BM98 の結合規則を適用後、確定した両端をコース時刻に変換し、区間ごとに 1 回採点。                                              | `compose.test.ts` で 17、SF、SG を確認。解決後も同じ側で重なる区間にはエラーを返す。端点の組に変換した後は元の規則を区別できない。                                                      |
| ポーションと STRICTMINE          | 3 → 3                   | KaleidBeat のヘッダー仕様に従い、通過直後の GREAT も対象に追加。保持と押下は別に処理。                                        | `strict-mine-equivalence.test.ts` で LR2・beatoraja の実プレイとリプレイを通過後 10、200 ms で比較。判定ランク変更時の境界は要検証。                                                    |
| ダミーノート                     | 3 → 3                   | KaleidBeat のチャンネル仕様に従い、表示専用で採点対象外。                                                                     | `dummy-notes.test.ts`。スキンの描画範囲とオブジェクト重複時の見た目は未比較。                                                                                                           |
| 4K・6K                           | 2 → 3                   | 両方を宣言した場合、Qwilight は 4K、bmz-player は後の宣言を優先。Qwilight に従う。                                            | `generic-bmson-play.test.ts` で手動・AUTO を検証。実コントローラー、タッチ、ターミナル描画は未検証。                                                                                    |
| 8K                               | 0 → 3                   | bmz-player のテストに従い 16 を左端の通常鍵に割り当てる。参照した Qwilight に 8K 宣言はない。                                 | `generic-bmson.test.ts` で空き列のある譜面を変換。UE 本体は未確認。                                                                                                                     |
| FOOTPEDAL                        | 0 → 3                   | KaleidBeat のチャンネル仕様とスキン定義に従い、26 と 17・57 を独立した入力に割り当てます。                                    | `foot-pedal.test.ts`。種別 19 と代替スキンのレーン割り当ては単体テストで確認しました。実機表示は未検証です。                                                                            |
| BGAOVERFLOW                      | 3 → 3                   | 内蔵・LR2・beatoraja の各スキンで BGA をカバーより手前に置き、カバーの範囲をノートから除外。                                  | `play-frame.test.ts` と `overflow.test.ts` で描画順とマスクを確認。実機表示は未検証。                                                                                                   |
| TARGETHASH                       | 2 → 3                   | KaleidBeat のインポート仕様では同梱譜面を SHA-256 で特定。差分側で見つからない素材を、同じ読み込み元の対象譜面から探す。      | `collection.test.ts` でフォルダと ZIP を検証。対象がない場合や複数ある場合は関連付けない。ファイル移動、IR 照会、Registry への関連付けは行わない。                                      |
| CHANGEOPTION                     | 3 → 3                   | [nanasigroove 1.552 と HDX 1.18](./chart-authored-options.ja.md)。現行の 774 指定で A6 適用 59 件、初期指定限定 22 件を確認。 | `course/nonstop/chart-options.test.ts` で適用時刻、解除、ステージ境界、診断を確認。描画式と同時刻の競合は原典との一致を未確認。                                                         |
| DISPLAYBPM                       | 1 → 3                   | KaleidBeat のヘッダー仕様に従い、正の数値で選曲画面の表示だけを上書き。                                                       | `display-bpm.test.ts` で変換、ノート時刻、プレイの指紋を確認。LR2・beatoraja の選曲画面の数値を検証。ほかのスキンとリモートカタログの要約は未検証。                                     |
| BMC・BMD                         | 3 → 3                   | KaleidBeat の BMD 仕様を参照。BMC は BMS 構文を使い、BMD は大小文字の異なるスロットと SoundFont 指定を保持。                  | `collection.test.ts` と Registry の `analyze.test.ts`、`manifest.test.ts`、`identify.test.ts`。波形比較とリモート配信全体の検証は未実施。                                               |
| その他の歴史的命令・システム音声 | Unknown → Unknown       | 個別の既存テストと[互換性資料](../format-compat.ja.md)を参照。                                                                | BM98、LR2、HDX、ED-rian、beatoraja との網羅的な再比較は未実施。                                                                                                                         |

## スコアとリプレイ

NONSTOP の連結規則 5 はゾーンの採点と宣言された鍵盤構成を保持します。古いリプレイは記録された版で再構築します。動的分岐の採択結果は既存の記録に含まれます。評価時刻や GREAT の遅押し範囲が変わると、スコアが変わることがあります。修正前の開発版で記録した STRICTMINE のリプレイは再判定結果が変わる可能性があります。Be-Music Play では動的分岐、鍵盤宣言、STRICTMINE、判定付きゾーン、ペダルを使う譜面の自己ベストを、レーンの解釈を含む別のキーで保存します。旧記録にはプレイ時の配置や時間軸が残っていないため、元のキーに保持します。コースの記録キーには、該当するステージのハッシュごとに同じ接頭辞を付けます。該当するステージがないコースのキーは変わりません。鍵盤宣言は[プレイの指紋](../fingerprint-spec.ja.md)に反映し、原本のハッシュは変更しません。外部 IR への送信や送信条件の緩和は行っていません。送信資格と旧スコアとの同等性は別途検証が必要です。

同じ BMC・BMD ファイルでも、パスから 17 をペダルと判定すると FREE ZONE の場合と指紋が変わります。Registry のスキャンと単体識別で指紋が一致し、ファイルの SHA-256 が変わらないことを確認しました。`scoreboard.test.ts` では、記録時と異なる解釈で指紋を再構築すると送信準備が止まります。ペダル譜面で MIRROR、RANDOM、S-RANDOM、DP FLIP をテストしました。Chromium の `foot-pedal.spec.ts` では、LR2 種別 19 のテスト用スキンでチャンネル 26 とスクラッチが別レーンに描画されることをピクセル単位で確認しました。B キーと左 Shift キーを押すと、ペダル（26 またはパスで識別した 17）とスクラッチ（16）を別々に記録します。どちらの譜面でもリプレイを開き直して判定の一致を確認しました。物理ペダルの入力と原典プレイヤーでの表示は未検証です。

bmson の解像度を変更すると、分岐位置、BPM・STOP・スクロール、ロングノートの両端も新しいパルス単位に変換します。`bmson-conditional.test.ts` で、正の長さが丸めによってゼロになる場合に変換が失敗することを確認しました。

## 再検証の方法

全体テストは `pnpm test`、静的検査は `pnpm run check` で実行します。ストレージを模擬する Registry の性能テストは `REGISTRY_PERF=1 pnpm test pipeline-perf.test.ts` で別途実行します。`pnpm run bench --packages chart-model --time 5 --warmup-time 2` は公開関数のベンチマークの網羅性を確認する短時間の実行です。改修前後の性能差や Web Audio の遅延は評価できません。
