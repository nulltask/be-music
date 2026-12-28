[English version](./README.md)

# @be-music/chart-model

beat 解決、イベント順序、ロングノート解決、タイミング、ノートの意味、プレイ形態、譜面フィンガープリントなどの譜面意味論 helper です。[`@be-music/chart-source`](../chart-source/README.ja.md) の pure IR を読みます。

このパッケージは実行環境に依存しません。Node の組み込みモジュールを import せず、DOM や Node 専用のグローバルも使いません。

[BMS 実装仕様](../../docs/bms-spec.ja.md)、[bmson 実装仕様](../../docs/bmson-spec.ja.md)、[譜面フィンガープリント仕様](../../docs/fingerprint-spec.ja.md) を参照してください。

## レーンモード自動判定

`resolveChartPlayVariant` は、譜面の宣言、なければ使用チャンネルから、次のいずれかのモードに決めます。

- `5 KEY SP`
- `5 KEY DP`
- `7 KEY SP`
- `14 KEY DP`
- `9 KEY`
- `24 KEY SP`
- `48 KEY DP`
- `N KEY GENERIC`（1〜70 鍵）

譜面が宣言したモードは、レーンの規則より先に決まります。KaleidBeat 譜面の 4 / 6 / 8 KEY（`bms.keyMode`）、bmson の `mode_hint` の `generic-Nkeys`、同じく `keyboard-24k` / `keyboard-24k-double`、LRX 譜面の `lanetype` の順に調べます。

拡張子で判定に関わるのは `.pms` と `.n2s` だけです。これらのファイルはレーンの規則より先に `9 KEY` になります。`.bms`、`.bme`、`.bml` は使っているレーンで決まるので、6 / 7 鍵の列がない `.bme` の譜面は `5 KEY` です。

- `11..19` をすべて使う 1P keyboard、または従来 名前を言ってはいけないあのゲーム 2P channel を含まない PMS-STD `22..25` も `9 KEY` として判定します。
- 拡張レーンチャンネル (`1A..1O` / `2A..2O`、またはホイールの `1P` / `1Q` / `2P` / `2Q`) があれば、ほかのどのレーンの規則よりも優先して `24 KEY SP` / `48 KEY DP` と判定します。

判定規則は次の順に調べ、最初に当てはまったものを採ります。「9 KEY のレーン配置」は次の 3 つの内容規則のいずれかです。`17` があり `21` / `26..29` がない `#PLAYER 3`、2P のレーンがなく `11..19` をすべて使う譜面、`21` / `26..29` なしで `22..25` を使う譜面です。「2P」は `2x` のレーンを 1 つでも使うことを指します。レーンの使用は `1x` / `2x` のレーンと `5x` / `6x` のロングノートで数えます。`3x` / `4x` の不可視オブジェクトは、5・7・10・14 KEY の判定に数え、2P 側にあれば 9 KEY の配置とはみなしませんが、不可視オブジェクトだけで 9・24・48 KEY にはなりません。地雷は数えません。

```mermaid
flowchart TD
  hint{"宣言したモード?<br/>keyMode / mode_hint / lanetype"} -->|あり| declared["宣言したモード"]
  hint -->|なし| ext{"拡張レーン<br/>1A..1Q / 2A..2Q?"}
  ext -->|"あり: 2P ? 48 : 24"| kb["24 KEY SP / 48 KEY DP"]
  ext -->|なし| pms{".pms / .n2s?"}
  pms -->|はい| nine["9 KEY"]
  pms -->|いいえ| sig{"9 KEY の<br/>レーン配置?"}
  sig -->|はい| nine
  sig -->|いいえ| keys67{"18 / 19 / 28 / 29<br/>を使う?"}
  keys67 -->|"はい: 2P ? 14 : 7"| seven["7 KEY SP / 14 KEY DP"]
  keys67 -->|"いいえ: 2P ? 10 : 5"| five["5 KEY SP / 5 KEY DP"]
```

ターミナルプレイヤーで各モードのチャンネルがどのキーに割り当たるかは [`@be-music/player-terminal` — レーンの入力割り当て](../player-terminal/README.ja.md#レーンの入力割り当て) を参照してください。
