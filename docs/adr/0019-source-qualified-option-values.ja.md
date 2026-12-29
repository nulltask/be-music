[English](./0019-source-qualified-option-values.md)

# 0019: オプションの値に参照元を持たせ、リプレイは決めた規則で再判定する

ステータス: [ADR 0071](./0071-versions-start-at-zero.ja.md) が一部を置き換えました。以前の書き方の値（`lr2:RANDOM`・`beatoraja:RANDOM`・`dx:RANDOM`・`dx:S-RANDOM` と、参照元が付く前に保存した設定）はもう変換しません。ルールセットの最初の安定版のリビジョンは `/2` です。

プレイオプションを判定ルールセットから独立させる作業を進めています。多くのオプションは参照元が一つですが、同じ名前でも参照元によって意味が変わるものがあります。[#774](https://github.com/nulltask/be-music/issues/774)

| 名前                      | LR2                            | beatoraja                              | AC（`dx`）        |
| ------------------------- | ------------------------------ | -------------------------------------- | ----------------- |
| RANDOM                    | randFix 付きのシャッフル       | Java `Random` によるレーンごとの抽選   | 暫定で LR2 と同じ |
| S-RANDOM                  | 空いたレーン、縦連しきい値なし | 40 ms 未満の縦連を避ける               | 暫定で LR2 と同じ |
| CONVERGE                  | 1 レーンへの集中               | PMS の縦連優先配置                     | —                 |
| GROOVE、EASY、HARD、DEATH | LR2 のゲージ表                 | beatoraja のゲージ表（NORMAL、HAZARD） | AC のゲージ表     |
| EX-HARD、ASSIST-EASY      | —                              | beatoraja の表                         | AC の表           |

今はどれを使うかを判定 ruleset が決めています。オプションやゲージをどの ruleset でも使えるようにすると、ruleset では決められなくなります。

BATTLE は値の上ではすでに分かれています。LR2 の BATTLE は `TWO-PLAYER` として保存し、`BATTLE` は beatoraja と AC の「1 人で両サイド」です。参照元が必要なのは表示名だけです。

## 決定

**衝突する値には参照元を付けます。** 形式は `<source>:<NAME>` で、例は `lr2:S-RANDOM`、`beatoraja:S-RANDOM`、`beatoraja:HARD`、`dx:HARD` です。source は `lr2`、`beatoraja`、`dx` のいずれかです。後に [ADR 0044](./0044-plugout-ruleset.ja.md) が、独自のゲージとゲージの段階を持つ `plugout` を加えました。

- **参照元を付ける名前:** 2 つの参照元が違う動作で定義している名前だけです。1 つの参照元しか定義していない名前（SPIRAL、SCATTER、H-RANDOM、P-ATTACK など）はそのままにし、`@be-music/player-engine` の対応表で参照元を引きます。
- **参照元のない衝突値は ruleset 相対です:** 「判定する ruleset 自身のもの」を意味します。既存の値はすべて今この意味なので、既存の設定・リプレイ・Scoreboard の結果は書き換えなしで意味が変わりません。
  - 保存済みの設定（[#692](https://github.com/nulltask/be-music/pull/692) の設定ドキュメント）は、移行時に選んでいる ruleset を参照元として、一度だけ参照元付きの値に移行します。
  - リプレイは書き換えません。読み込み側が、判定する ruleset に合わせて参照元のない値を解決します。
- **オプションの時系列はプリミティブのままです**（[ADR 0018](./0018-replay-option-timeline.ja.md)）。参照元付きの値は文字列です。型付きのエンジン項目（`play.gauge`、`play.randomLane`）も同じ文字列を受け取ります。
- **スキン:** LR2 と beatoraja のボタンはそれぞれの参照元の値を巡回し、表示名は参照元を除いた名前を読みます。別の参照元の値は、そのスキンで最も近い表示名で表示し（例: `beatoraja:HARD` は HARD）、選択は Options ダイアログ から行います。Options ダイアログ は選択肢を参照元ごとにまとめます。

```mermaid
flowchart LR
  value["オプションの値"] --> qualified{"参照元付き？"}
  qualified -->|"lr2:HARD"| fixed["その参照元の動作"]
  qualified -->|"HARD"| relative["判定する ruleset 自身のもの"]
```

**リプレイは決めた規則で再判定します。** プレイヤーはリプレイをプレイした ruleset で、Scoreboard はすべての ruleset で再シミュレーションします。別の ruleset で再判定するときの扱いを、オプションごとに次の 3 つのどれかに決めます。

| 扱い           | 意味                                                                                                                  | オプション                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 記録どおり     | 記録した効果をそのまま再生し、抽選し直さない。                                                                        | レーン配置（実効譜面を記録している）、譜面加工、表示オプション、テンポ             |
| 持ち越し       | 再判定先の ruleset でオプションを適用し直す。参照元付きの値は参照元を保ち、参照元のない値は再判定先のものに解決する。 | ゲージ、ゲージ自動シフト、CUSTOM JUDGE（ruleset ごとの定義ができたら）、2 人プレイ |
| ruleset のもの | 選択に関係なく、再判定先の ruleset 自身の規則を使う。                                                                 | 判定幅、判定アルゴリズム、ロングノーツ終端の判定幅、地雷の判定、スコア             |

- **再判定先が定義していない参照元なしの値**（例: beatoraja での古い `P-ATTACK`）は、その再判定先の結果を「再判定不可」とし、理由を付けます。例外は投げず、似た値に置き換えることもしません。
- **入力は補いません。** プレイした ruleset で落ちた時点で止まったプレイは、その時点までだけ再判定します。再判定先では生き残っていたはずの場合、結果は「途中まで」とし、ランキングには載せません。
- **ruleset をまたいだ読み方がまだ決まっていないオプション**は、他の ruleset では「再判定不可」にします。今の CUSTOM JUDGE やゲージ自動シフトのように黙って外すことはしません。
- これらの読み方を変えたときは ruleset のリビジョン（`lr2/0` など）を上げ、Scoreboard が保存済みの結果をリプレイから計算し直すようにします。

## 影響

- `docs/play-options.md` の各オプションに、参照元と再判定の扱いを書きます。新しいオプションは、これがないとマージしません。
- `PlayOptions` の型とリプレイの読み込みは参照元付きの文字列を受け付けます。この ADR より前の読み込み側は、参照元付きのゲージを知らないゲージとして拒否します。これは意図した失敗です。参照元付きのレーンの値はただのラベルとして読みますが、配置は記録してあるので問題ありません。
- 元に戻しにくいのは、設定の移行と「再判定不可」「途中まで」という結果です。参照元をまたいだプレイの記録と Scoreboard の扱いは、[#602](https://github.com/nulltask/be-music/issues/602) で別に決めます。

## 追補：RANDOM・S-RANDOM・CONVERGE・BATTLE での実装（#774）

この決定を実装する際に、次の 4 点を決めました。

- **BATTLE は 2 か所で衝突します。** LR2 の 2 人用 BATTLE（`TWO-PLAYER`）のほかに、beatoraja と AC の 1 人用 BATTLE も対応譜面（5 / 7 / 24KEY と 7KEY）とプレイが残すもの（LIGHT_ASSIST とスコア非保存）が違います。そのため 1 人用の複製は `beatoraja:BATTLE` と `dx:BATTLE` として参照元を付けます。`TWO-PLAYER` は参照元を付けず、どの ruleset でも選べます。2 人プレイのない beatoraja のルールでは、LR2 の作り方で譜面を作り、各プレイヤーを beatoraja のルールで判定します。
- **AC の RANDOM と S-RANDOM にも参照元を付けます**（`dx:RANDOM`・`dx:S-RANDOM`）。当面は LR2 のアルゴリズムで動きますが、あとで AC のアルゴリズムを入れても保存済みの値の意味は変わりません。AC に CONVERGE はありません。
- **設定は読み込むときに移行します。** 設定ドキュメントはまだバージョン 0 で、番号を上げずに形を変えてよいため、バージョンは追加しません。参照元のない値はドキュメントに保存した判定ルール（ないときは LR2）のものとし、次の保存で参照元付きの値を書きます。
- **スキンのボタン。** beatoraja のレーンと `optiondp` のボタンは beatoraja 自身の値を切り替えます。LR2 の RANDOM ボタンは #933 から LR2 自身のレーンの値、OFF・MIRROR・`lr2:RANDOM`・`lr2:S-RANDOM`・`SCATTER`・`lr2:CONVERGE`（OpenLR2 の `random` 0〜5）を切り替えます。それまではすべてのレーンオプションを切り替えていました。どちらも、ほかの参照元の値は参照元を除いた名前で表示し、LR2 のボタンはその名前のセルから次へ進みます（LR2 にない値は OFF になります）。

一覧は `@be-music/player-engine/ruleset` の `QUALIFIED_OPTION_SOURCES` です。

## 追補：シードと再判定の結果（#933）

- **レーンのランダムはすべてシードで抽選します。** LR2 と AC のアルゴリズムも、beatoraja と同じく Java の `Random` の移植でその側のシードから抽選し、どの判定ルールでも同じです。シード（抽選したときは 0〜16777215、入力したときは任意の Java の long 値）は `play.options.randomSeed1P` / `randomSeed2P` に記録し、どのルールでも入力と再利用ができます。シードで LR2 と AC の配置を再現できるのは Be-Music の中だけで、LR2 では再現しません。beatoraja の地雷の ADD RANDOM、PMS の RANDOM PLAYABLE、ロングノートの追加は参照元と同様にシードを使いません。リプレイと Scoreboard はこれまでどおり記録した配置を適用するため、シードはプレイの再現のためのもので、判定には使いません。
- **結果。** `@be-music/player-engine/replay` の `rejudgeReplay` と `rejudgeCourseReplay` は `simulated`・`truncated`・理由（`gauge`・`custom-judge`。`gauge-auto-shift` は、下記のとおりゲージオートシフトがどのルールセットでも読めるようになるまで理由でした）付きの `not-simulated` のどれかを返します。`simulateReplay` はそのままのシミュレーターで、ルールセットにないゲージでは引き続き例外を投げます。AC のルールでの参照元のない `DEATH` は、EX-HARD として読まず、コース以外では `not-simulated` です。コースのステージはコースのゲージの対応を使い、LR2 以外での LR2 のアタックゲージと LR2 での EX-HARD・ASSIST EASY を除くすべての選択を定義します。
- **truncated** は、先にプレイしたルールセットで再判定して決めます。そのサバイバルゲージが空になった時刻（`SimulateReplayOptions.onFailure`）でほかのルールセットも止め、入力も後のノートの期限もそこまでです。Scoreboard は truncated の結果を `outcome = 'truncated'` として保存し、自己ベスト・ランキング・一覧には含めません。`not-simulated` のルールセットは行を保存せず、送信の応答の `notSimulated` で返します。
- **リビジョンはまだ上げません。** ルールセットは開発用のリビジョン `/0` のままで、その規則は番号を上げずに変わります（[リプレイのバージョニング](../replay.ja.md#バージョニング)）。`/1` はそれ以前のリリースがすでに書いています。そのためこれらの読み方は `/0` のまま出し、この ADR が求める番号の更新は最初の安定版のリビジョンから適用します。Scoreboard には保存済みの結果を再計算する処理がまだありません。

## 追補：どのルールセットでも使える PRACTICE とゲージオートシフト（#933）

- **PRACTICE** はどのルールセットでも使え、設定は判定ルールが読みます。GAUGE TYPE はそのルールセットのゲージを並べ（LR2：GROOVE・HARD・HAZARD・EASY・P.ATTACK・G.ATTACK、AC：ASSISTED EASY・EASY・NORMAL・HARD・EX-HARD、beatoraja はこれまでどおり）、GAUGE CATEGORY は beatoraja だけのものです。JUDGERANK はそのルールセットの表での judgerank（%）で（LR2 では `#RANK` の表で、25 / 50 / 75 / 100 が `#RANK` 0〜3）、LR2 では TOTAL をそのまま使います。AC は判定幅が固定でゲージが TOTAL を使わないため、どちらも読みません。練習のプレイはこれまでどおり何も保存せず Scoreboard にも送らないため、再判定での扱いはありません。
- **ゲージオートシフトは「持ち越す」** 扱いで、上の決定の表のとおりどのルールセットでも適用し、`gauge-auto-shift` は `not-simulated` の理由ではなくなります。beatoraja の方式は意味を変えず、各ルールセットのゲージの並び（`@be-music/player-engine/ruleset` の `resolveGaugeShiftLadder`、緩い順）で読みます。

  | ルールセット | 単曲                                             | 段位コース                     | EXPERT / NONSTOP コース                        |
  | ------------ | ------------------------------------------------ | ------------------------------ | ---------------------------------------------- |
  | beatoraja    | ASSIST EASY・EASY・NORMAL・HARD・EX-HARD・HAZARD | CLASS・EXCLASS・EXHARDCLASS    | CLASS・EXCLASS・EXHARDCLASS                    |
  | LR2          | EASY・GROOVE・HARD・DEATH（LR2 の HAZARD）       | GRADE・GRADE-HARD・GRADE-DEATH | COURSE-EASY・COURSE・COURSE-HARD・COURSE-DEATH |
  | AC           | ASSISTED EASY・EASY・NORMAL・HARD・EX-HARD       | CLASS・EXCLASS・EXHARDCLASS    | CLASS・EXCLASS・EXHARDCLASS                    |
  - CONTINUE は並びを使いません。空になったゲージのまま最後まで遊びます。
  - SURVIVAL TO GROOVE は、コース以外でサバイバルゲージから、ルールセットの既定の回復ゲージ（NORMAL、LR2 では GROOVE）に切り替えます。
  - BEST CLEAR と SELECT TO UNDER は並びを並行して動かします。最低ゲージはその並びで読み（LR2 には ASSIST EASY がないため、ASSIST EASY は EASY と読みます）、コースでは最も緩いコースのゲージから始め、各コースのゲージはそれぞれの値を次のステージへ持ち越します。
  - AC にはコース以外で HAZARD がないため、並びの最上位は EX-HARD です。LR2 の P.ATTACK と G.ATTACK は並びにありません（より難しいクリアではなく別のものを判定します）。BEST CLEAR と SELECT TO UNDER ではそのゲージだけで、CONTINUE と同じく最後まで遊びます。そうしたリプレイは、ゲージのためにほかのルールセットではもともと `not-simulated` です。
  - 2 人プレイでは両プレイヤーのゲージを切り替えるため、どちらの側のリプレイも同じ切り替えを再現します。

- **リプレイには方式と最低ゲージを記録し**（`play.gaugeAutoShift`・`play.bottomShiftableGauge`）、結果の `gauge.values` とコースのステージの `play.course.carryIn.gauges` は並行するゲージをそのルールセット自身のゲージ ID で記録します。シミュレーターは同じ並びを組み立てるため、リプレイは切り替えを決定的に再現します。これらの読み方は、前の追補のとおり開発用のリビジョン `/0` のまま出します。

## 追補：ソースが同じに定義するオプションは 1 つの値にする

LR2（OpenLR2）・beatoraja・AC / PC 版のレーンオプションを比べた結果、プレイする内容が変わらない修飾付きの値が 2 つありました。

- **RANDOM は 1 つのオプションにします。** LR2・beatoraja・AC はいずれも譜面全体で鍵盤を 1 回並べ替え、スクラッチは動かしません。どれもすべての配置が同じ確率で出ます。違うのは乱数を配置に変える手順だけで、LR2 の乱数列は Be-Music では再現できません。そこで RANDOM は修飾を付けない値にし、beatoraja の `LaneRandomShuffleModifier` と同じ手順で引き（シードから beatoraja と同じ配置になります）、そのあと LR2 の固定鍵盤（`randFix`）が 1P の元の 1 鍵を選んだ鍵盤へ移します。9 鍵では使いません。どのルールセットでも、RANDOM は LR2 と同じく Fixed key 2P を無視します。[#1093](https://github.com/nulltask/be-music/issues/1093)
- **AC の S-RANDOM は LR2 のものと同じです。** どちらもノートを 1 つずつ置き、縦連を避けません。40ms 以内の縦連を避ける beatoraja のものは別に残します。S-RANDOM の修飾は `lr2:S-RANDOM` と `beatoraja:S-RANDOM` だけになり、AC のルールでの修飾なしの S-RANDOM は `lr2:S-RANDOM` と読みます。Options ダイアログでは **S-RANDOM (LR2 / DX Mode)** と表示します。
- **以前の値もそのまま使えます。** `lr2:RANDOM`・`beatoraja:RANDOM`・`dx:RANDOM`・`dx:S-RANDOM` は `RANDOM` と `lr2:S-RANDOM` と読みます（`canonicalOptionValue`）。保存済みの設定は読み込むときに移行し、配置を記録しているリプレイは書き換えません。LR2 の RANDOM ボタンは OFF・MIRROR・RANDOM・`lr2:S-RANDOM`・SCATTER・`lr2:CONVERGE` の順に切り替え、beatoraja のボタンの RANDOM の枠は修飾なしの RANDOM です。

CONVERGE と BATTLE はソースごとに定義が違うので、修飾付きのままにします。比較で見つかった残りの違いは [#1076](https://github.com/nulltask/be-music/issues/1076) と [#1077](https://github.com/nulltask/be-music/issues/1077) で扱います。

## 追補：参照元つきのゲージはどのルールセットでも参照元を保つ（#1171）

決定の表では、ゲージは「引き継ぐ」オプションで、修飾付きの値は参照元を保つとしていました。エンジンが実装していたのは修飾なしの読み方だけでした。ゲージの選択に参照元を付けられるようにし（`lr2:HARD`、`beatoraja:EX-HARD`、`dx:ASSIST-EASY`）、どのルールセットで判定しても、その参照元のゲージを使います。

```mermaid
flowchart LR
  pick["ゲージの選択"] --> qualified{"修飾付き?"}
  qualified -->|"lr2:HARD"| source["LR2 のゲージ"]
  qualified -->|"HARD"| own["判定するルールセット自身のもの"]
  source --> play["選んだルールセットで判定"]
  own --> play
```

- **ゲージの参照元に従うもの：** ゲージ表と TOTAL の読み方（LR2 の整数 TOTAL と既定値の曲線、beatoraja のモード別の表、AC の単位）、LR2 の GROOVE と EASY の地雷の下限 2 %、ゲージオートシフトのラダー、そのラダーで読む最低ゲージ、SURVIVAL TO GROOVE の移行先、選択に対応するコースゲージとステージ間で引き継ぐ値、コースのステージを終わらせる規則（LR2 のコースゲージは 2 % 未満、段位ゲージは 0）、そのゲージでクリアしたときのランプ。
- **判定するルールセットに従うもの：** 判定幅、判定対象ノートの選び方、ロングノートの種類、地雷の発動と POOR の加算、HCN のティック、スコア、最上位のランプとフルコンボ系のランプ、「すべてのノートを判定したときだけコースをクリアする」という LR2 の規則。
- **ノート数。** 参照元のゲージは、判定するルールセットが出す判定の数で増減量を決めます。すべて PGREAT のプレイは、参照元の TOTAL だけ回復します。AC の判定で LR2 のゲージを使うと、チャージノートは AC の判定どおり 2 回数えます [I]。この組み合わせを定義する参照元はなく、Be-Music が組み合わせたものです。
- **修飾付きの選択は、その参照元のメニューにあるゲージだけを指します**（`resolveGaugeTypes`）。`lr2:EX-HARD`、`beatoraja:P-ATTACK`、`dx:DEATH` は受け付けず、似たゲージにも読み替えません。判定するルールセット自身で修飾した選択は、そのルールセットの修飾なしのゲージと同じです。PRACTICE の GAUGE TYPE は、のちに修飾付きの選択を受け付けるようになりました（次の追補を参照）。
- **リプレイ。** `play.gauge` と `play.gauge2P` は選択した値をそのまま持ちます。ゲージがほかの参照元のものである結果は、`gauge.source` にその参照元を記録します。この欄がなければ判定したルールセット自身のゲージなので、既存のリプレイと結果の意味は変わりません。修飾付きの選択は `not-simulated` の理由になりません。`lr2:P-ATTACK` は beatoraja と AC でも LR2 の P.ATTACK で再判定します。この追補より前のリーダーは修飾付きのゲージを拒否します。これは意図した失敗です（「影響」を参照）。
- **ホスト。** ターミナル版は `--gauge` で修飾付きの選択を受け付けます。Options ダイアログは、判定するルールセット自身のゲージを修飾なしの値で並べ、続けてほかの参照元のゲージを参照元の名前つき（`HARD (LR2)`）の修飾付きの選択として、レーンオプションと同じように参照元ごとにまとめて並べます。ルールセットを切り替えても修飾付きの選択は保ち、新しいルールセットにない修飾なしの選択は GROOVE に戻します（`keepGaugePick`）。スキンのボタンは参照元のセルを保ちます。修飾付きの選択はゲージの種類で表示し、そこから修飾なしの次のゲージへ進みます。LR2 の段位認定コースが EASY と G.ATTACK を戻す処理は、ゲージの種類を見て参照元を保ちます（`beatoraja:EASY` は `beatoraja:GROOVE` でプレイします）[I]。これらの読み方は開発用リビジョン `/0` のまま出します。

## 追補：PRACTICE の GAUGE TYPE はほかの参照元のゲージを受け付ける

#1171 の追補では PRACTICE を判定するルールセット自身のゲージ一覧に留めたため、ゲージの規則が PRACTICE でだけ選べないまま残っていました。たとえば LR2 の判定で beatoraja の ASSIST EASY を練習できませんでした。PRACTICE の GAUGE TYPE も、プレイのゲージ選択と同じく参照元で修飾した選択（`beatoraja:ASSIST-EASY`、`lr2:G-ATTACK`、`dx:ASSISTED-EASY`）を受け付けます。

- **ゲージの参照元に従うもの：** その参照元の PRACTICE が作るゲージ、PRACTICE の TOTAL の読み方（LR2 はそのまま使い、beatoraja は NORMAL 以下のゲージで範囲内に残ったノーツ数で換算し、AC は読みません）、そのゲージの範囲に収めた GAUGE VALUE、beatoraja のゲージに対する GAUGE CATEGORY、ゲージオートシフトのラダー。ゲージは、修飾付きのゲージ選択と同じく、判定するルールセットが出す判定の数で数えます。
- **判定するルールセットに従うもの：** 判定幅と PRACTICE の JUDGERANK、JUDGERANK と TOTAL をそもそも出すかどうか（AC のルールではどちらも出しません）[I]。
- **一覧。** 修飾付きの PRACTICE の選択は、その参照元自身の PRACTICE の一覧にあるゲージだけを指します（`splitPracticeGaugePick`）。`lr2:ASSIST-EASY` は受け付けません。Options ダイアログと小節の選択画面は、判定するルールセット自身の PRACTICE のゲージを修飾なしの値で並べ、続けてほかの参照元のゲージを参照元の名前つき（`ASSIST EASY (beatoraja)`）の修飾付きの選択として並べます。ルールセットを切り替えても修飾付きの選択は保ち、新しいルールセットにない修飾なしの選択はその既定のゲージに戻します（`keepPracticeGauge`）。
- **プレイ自身のゲージ選択は PRACTICE には使いません。** PRACTICE は GAUGE TYPE のゲージでプレイします。以前は、判定するルールセットにないゲージの選択（LR2 での `beatoraja:ASSIST-EASY`）があると、練習のプレイが RangeError で止まりました。
- 練習のプレイは何も保存せず、再判定もしないので、リプレイと結果には影響しません。

## 追補：ロングノートの種別はルールセットの規則ではない

この決定では、ロングノートの種類をルールセット自身の規則に含めていました。[ADR 0063](./0063-long-note-kinds.ja.md) は種別（LN、CN、HCN、HLN）をそこから外し、どのルールセットでも譜面とプレイオプションが決めるようにしました。判定幅や刻みなど、その種別をどう判定するかは、引き続き判定するルールセットのものです。上の本文で、ルールセットの判定方法を理由にチャージノートを 2 回数えるとしている箇所は、種別が理由になり、数はどのルールセットでも同じです。
