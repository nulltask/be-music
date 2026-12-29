[English version](./0074-be-music-json-layout.md)

# 0074: Be-Music JSON では、譜面の 1 つの事実を 1 か所だけに置く

## 背景

Be-Music JSON（[仕様](../json-spec.ja.md)）は、BMS と bmson のパーサーに合わせて項目を足しながら大きくなりました。その結果、1 つの譜面が同じ事実を何度も持つようになっていました。

- bmson のタイトルや TOTAL など 12 個の値が、`metadata` と `bmson.info` の両方にありました。`metadata.total` を 300 に変えると、再生は 300、書き出しは 100 になります。エディターには、2 つをそろえるための専用のコードがありました。
- 1 つのノーツが `events`、`preservation.bms.sourceLines`、`preservation.bms.objectLines` にありました。リポジトリの譜面 42 件では、JSON の約 7 割を `preservation` が占め、全体は元のファイルの 12 倍の大きさでした。
- `bms.wavCmd` と `bms.option` は、`bms.wavCmds` と `bms.options` の 1 項目の写しでした。

境界もあいまいでした。`preservation` は譜面を書き戻すための補助と説明していましたが、小節線、フィンガープリント、NONSTOP、LR2 EXTRA がこれを読んでいました。また、再生の準備で計算する値（`wavGain`、`channel26Role` など）が、ファイルにある値と同じ場所に入っていました。

バージョンはすべて `0` です（[ADR 0072](./0072-versions-start-at-zero.ja.md)）。今なら、古い文書を変換するコードを置かずに構成を変えられます。

## 決定

Be-Music JSON は、共通の区画と形式ごとの区画を並べる今の形を保ち、次の 3 つの規則に従います。

1. **1 つの事実は 1 か所に置く。** 複数の形式にある値は、共通の区画（`metadata`、`resources`、`measures`、`events`）だけに置きます。単位が形式によって違う値は、単位も一緒に持ちます（`total: { value, unit }`、`rank: { value, unit }`）。
2. **`preservation` は、譜面を書き戻すためだけに使う。** なくても、再生、判定、フィンガープリントは変わりません。
3. **ファイルには譜面が述べる内容だけを置き、Be-Music が計算した値は置かない。** 準備した値は、譜面とイベントの `prepared` に置き、保存しません。

元の譜面が省略した値は、省略したままにします。値が必要なコードが、その形式の既定値を補います。`total` のない bmson の譜面には `metadata.total` がなく、`resolveChartTotal` が 100% として読みます。

再生には、元のテキストの情報もいくつか必要です。これらは `preservation` とは別の場所に置きます。`bmson.barLines` は小節線の本数です。小節線の位置は小節の始点と同じなので、本数だけを持ちます。`bms.wavLines` と `bmsLineOrder` は、LR2 が読む行の順番です。

マーカーやコメントのように、編集ツールが譜面と一緒に残す内容は、`editor` にツールの名前ごとに置きます。これは譜面の内容ではありません。Be-Music JSON の読み書きではそのまま保持し、再生、判定、フィンガープリント、ほかの形式への書き出しでは使いません。項目の中身はツールごとに決めるので、編集用の情報の種類が増えても、形式を変更する必要はありません。このためにイベントへ ID を付けることはしません。BMS や bmson のファイルには ID を残せないからです。ノーツについての項目は、小節、チャンネル、位置、値でノーツを示します。

```mermaid
flowchart LR
  subgraph file["ファイルにあるもの"]
    shared["metadata、resources、<br/>measures、events"]
    formats["bms、bmson、lrx"]
    preservation["preservation"]
    editor["editor"]
  end
  subgraph memory["メモリ上だけのもの"]
    prepared["prepared、diagnostics"]
  end
  shared --> play["再生、判定、<br/>フィンガープリント"]
  formats --> play
  prepared --> play
  shared --> writers["chart-writer"]
  formats --> writers
  preservation --> writers
  editor --> tools["編集ツール"]
```

変更は 3 段階で入れます。写しをなくし、値を本来の区画に移し、最後に準備した値を分けます。

## 検討した案

- **元のテキストを持ち、ほかはそこから作る。** ファイルは最も小さく、正確に書き戻せます。ただし、JSON を編集したり手で書いたりできません。編集した内容を元の文書と対応付けられないことは、[ADR 0029](./0029-opaque-bmson-fields.ja.md) で確認済みです。
- **形式ごとに別の型にする。** 形式の混同をコンパイラーが防ぎます。ただし、タイトルを読むだけで 3 つの型を扱うことになり、BMS と bmson のステージを混ぜた NONSTOP コースに当てはまる型がありません。
- **レーン、ノーツ、ロングノートの長さで表す中立なモデルにする。** 最も読みやすい形です。ただし、`#RANDOM` の分岐とロングノートの種類は、再生のために譜面を解決するまで決まりません。LR2 と beatoraja に合わせるには、元のオブジェクトも必要です。この役割は `@be-music/chart-model` の `ResolvedChart` がすでに持っています。
- **写しをなくすだけにする。** 値の食い違いは直りますが、残りの 2 つの規則は守られないままです。

## 影響

- この変更より前に書いた Be-Music JSON のファイルは変換しません。移した値を、元の場所から読むこともしません。キーの書き方も 1 つだけです。bmson の文書のキー（`chart_name`、`bpm_events`）や小文字だけの書き方は、読み取りの対象から外しました。
- Scoreboard はコースのステージ譜面をこの形で受け取るので、プレイヤーと同時にデプロイします。
- 譜面ファイルのフィンガープリントは変わりません。プレイの結果も、1 つの例外を除いて変わりません。`plugout` は、bmson の `judge_rank` を同じ数の `#RANK` と取り違えていたため、`judge_rank: 100` の譜面を EASY で判定していました。変更後は百分率として読み、NORMAL で判定します。リプレイは記録したときの値を持つので、以前のリプレイの結果はそのままです。
- ブラウザの曲一覧は、メモリを節約するために `preservation` を捨てています。変更後は、それでもターミナル版と同じ結果になります。以前は bmson の小節線も一緒に捨てていたので、4/4 以外の小節がある譜面では、曲一覧とリプレイでフィンガープリントが食い違うことがありました。オブジェクト行の順番も捨てていたので、NONSTOP の LR2 の配置では、時刻が最も早いノーツを LR2 の先頭ノーツとして扱っていました。調べた BMS 譜面の約 1 割で、LR2 の先頭ノーツは別のオブジェクトです。
- `total` や `judge_rank` のない bmson の譜面は、ないまま書き出します。以前は、編集した譜面に `total: 100` が付いていました。
- `rank` と `total` はオブジェクトになります。`chart.metadata` を直接読むスキンは、合わせて変更が必要です。
