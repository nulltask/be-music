[English version](./README.md)

# beatoraja との譜面の比較

`compare-beatoraja.ts` は、フォルダー内のすべての譜面を beatoraja 自身のパーサーと Be-Music の両方で読み、違いを報告します。比べるのは、キーモード、ノート数、すべてのノート・地雷・不可視オブジェクトのレーンと位置と時刻、ロングノートの終端と種類、地雷のダメージです。音、BGA、スクロール、判定は比べません。

## 実行方法

Java 21 と、beatoraja の JAR ファイルが 2 つ必要です。どちらもリポジトリには含まれていません。

- 比較したい版の beatoraja のソースにある `lib/jbms-parser.jar`。先に指定します。
- 任意の版の `beatoraja.jar`。bmson の読み込みに必要な JSON ライブラリのために使います。

```bash
BEATORAJA_CLASSPATH=path/to/jbms-parser.jar:path/to/beatoraja.jar pnpm run compare:beatoraja path/to/charts
```

環境変数の代わりに `--classpath` も使えます。`--output` は報告の出力先、`--limit` は読む譜面数の上限です。内容が同じ譜面は 1 回だけ読みます。`#RANDOM` は両方とも常に 1 を引きます。

報告は `tmp/compatibility/beatoraja-charts.json` に出力されます。JAR ファイルのハッシュ、種類ごとの違いの件数、譜面ごとに各種類 3 件までの例が入ります。手元のパスを含むので、コミットしないでください。

## 違いの読み方

違いがあっても、不具合とは限りません。まず[互換性ノート](../../docs/format-compat.ja.md)でその挙動を探してください。次の違いは意図したものです。

| 違い                                 | 理由                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 小数の STOP の後の `note-time`       | LR2 と同じく `#STOPxx` を整数として読む                                                                 |
| 負の BPM の後の `note-time`          | LR2 の逆走                                                                                              |
| `#LNOBJ` や LN による `note-extra`   | LR2 と同じく、始点のない終端と終端のない始点は通常ノートになる                                          |
| コロンのないオブジェクト行によるもの | LR2 はどの文字でも区切りとみなす。beatoraja は行を `#` から読み、小節番号とチャンネル番号をノートにする |
| `mode` が `POPN_9K`                  | 9 KEY はチャンネルからも検出する                                                                        |
| `mode` が `BEAT_7K` と `BEAT_5K`     | bmson の譜面は `beat-7k` ではなく、使っているレーンで決まる                                             |
| beatoraja が読まない命令によるもの   | `#STP`、`#LNTYPE 2`、24 / 48 KEY のチャンネルなど                                                       |

beatoraja は時刻を整数のマイクロ秒で持ち、STOP ごとに端数を切り捨てます。そのため、時刻は 2 µs に加えて、譜面の STOP 1 つにつき 1 µs までの差を許します。

見つけた例を残すときは、最小の譜面に縮めて、それを読むコードの隣にテストを追加してください。
