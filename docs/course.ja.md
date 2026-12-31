[English version](./course.md)

# コースと段位認定

**コース**は複数の譜面を続けて遊ぶ形式です。代表例の**段位認定**では、段位ゲージをステージ間で引き継ぎ、コース全体で一つの結果を出します。

LR2 と beatoraja のコースファイル、難易度表のヘッダー、ナナシグルーヴ2 の譜面リストを読み込めます。どの形式も `@be-music/player-engine/course` の `CourseDefinition` に変換し、共通のコースとして扱います。

ブラウザー版でコース中に画面がどう切り替わるかは、[コースと段位認定](./player-browser.ja.md#コースと段位認定)を参照してください。

```mermaid
flowchart LR
  lr2[".lr2crs<br/>(LR2, XML)"] -->|parseLR2CourseFile| def["CourseDefinition"]
  bjson["course/*.json<br/>(beatoraja)"] -->|parseBeatorajaCourseFile| def
  table["難易度表 header.json<br/>course / grade"] -->|parseTableHeaderCourses| def
  n2x[".n2x<br/>(ナナシグルーヴ2)"] -->|parseN2XCourseFile| def
  def -->|"resolveCourseStages<br/>(SHA-256、次に MD5 で照合)"| resolved["ResolvedCourse<br/>ステージ + 開始可否"]
```

## コースのモデル

| フィールド    | 意味                                                                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | コース名。                                                                                                                                                                                                                                         |
| `kind`        | `grade`（段位認定）、`expert`（プレイヤーが選んだゲージでステージをつなぐ）、`nonstop`（ステージを 1 本の連続したプレイにつなぐ）。                                                                                                                |
| `stages`      | 譜面を順番に並べたもの。それぞれ譜面ファイルの `md5` と `sha256`（小文字の 16 進）のどちらか、または両方で指し、手元にない譜面の表示用に `title` と `artist` を持てます。`.n2x` のステージは、ホストが譜面を見つけるまで `path` で譜面を指します。 |
| `constraints` | beatoraja のコース制約を表ヘッダーの名前で持ちます（下表）。未知の名前は捨て、グループごとに最初の 1 つだけを残します。beatoraja の `CourseData.validate` と同じです。                                                                             |
| `trophies`    | beatoraja のトロフィー（易しい順）：`{ name, missRate, scoreRate }`。BP 率が `missRate` % 以下かつスコア率が `scoreRate` % 以上を満たす最後のトロフィーを獲得します。                                                                              |
| `release`     | beatoraja の `release`。`false` ならそのコースのスコアはランキングに載せません。                                                                                                                                                                   |
| `keyMode`     | 想定するキーモード（LR2 の `line`、表の `mode`）。元の形式に書かれているときだけ持ちます。                                                                                                                                                         |
| `source`      | コースの取得元。`.lr2crs` なら LR2 の hash の生の値も持ちます。                                                                                                                                                                                    |

### 制約

| 名前                                                             | beatoraja の列挙子           | グループ | 意味                                                 |
| ---------------------------------------------------------------- | ---------------------------- | -------- | ---------------------------------------------------- |
| `grade`                                                          | `CLASS`                      | option   | 段位コース。レーンオプションなし。                   |
| `grade_mirror`                                                   | `MIRROR`                     | option   | 段位コース。MIRROR は可。                            |
| `grade_random`                                                   | `RANDOM`                     | option   | 段位コース。ランダム系オプションも可。               |
| `no_speed`                                                       | `NO_SPEED`                   | speed    | プレイ中のハイスピード・カバー類の変更を禁止。       |
| `no_good`                                                        | `NO_GOOD`                    | judge    | GOOD 判定なし。                                      |
| `no_great`                                                       | `NO_GREAT`                   | judge    | GREAT と GOOD の判定なし。                           |
| `gauge_lr2` / `gauge_5k` / `gauge_7k` / `gauge_9k` / `gauge_24k` | `GAUGE_LR2` … `GAUGE_24KEYS` | gauge    | 使う段位ゲージの表の組。                             |
| `ln` / `cn` / `hcn`                                              | `LN` / `CN` / `HCN`          | longNote | ロングノートのモードを定めていない譜面に使うモード。 |

難易度表のヘッダーは左列の名前で、beatoraja 自身のコースファイルは列挙子の名前で書きます。どちらも受け付けます。option グループの制約を持つコースは段位コース（`kind: 'grade'`）です。beatoraja の `CourseData.isClassCourse` と同じ判定です。

## 形式

### LR2 の `.lr2crs`

XML の `<courselist>` に、`title`、`line`（キーモード）、`type`、`hash` を持つ `<course>` 要素を並べたものです。LR2 はフィールド名の大文字小文字を区別して読み、Be-Music も同じです。

- **文字コード**：BOM、XML 宣言の `encoding`、厳密な UTF-8、Shift_JIS の順に判定します（`decodeCourseText`）。
- **`hash`**：32 文字のヘッダーに続き、ステージごとに 32 文字の譜面 MD5 が並びます。コースのバーには 10 ステージまで並びますが、LR2 は EXPERT・GRADE も含めどのコースも先頭の 5 ステージだけを遊びます（譜面の読み込み処理がプレイのたびにステージ数を 1〜5 に収める。`LR2body.exe` 0x4b0b0f）。そのためコースはその 5 ステージとして読みます。読まなかったステージの数は `countLR2UnplayedStages(course)` で数えられ、Web プレイヤーはファイルを読み込んだときに知らせます。ヘッダーの 10 文字目がコースの種類です。
- **`type`**：OpenLR2 にならい（`expert` / `nonstop` / `grade` テーブルとスキンの op 291-293）、`0` が EXPERT、`1` が NONSTOP、`2` が GRADE です。`type` 要素がなければヘッダーの 10 文字目を使います。
- **制約**：この形式には制約の欄がありません。GRADE のコースには `grade` と `gauge_lr2` を付けます。LR2 は GRADE コースの開始時に両サイドのレーンオプションをオフにする（[Main.cpp M1124-M1170](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/Main.cpp#L1124-L1170)）ので、正規しか使えません。表の旧形式 `grade` リストは jbmstable-parser の読み方どおり `grade_mirror` のままです。
- **LR2 のその他のリセット**：同じ処理で、EASY と G-ATTACK のゲージは GROOVE になり、HIDDEN / SUDDEN、アシスト（オートスクラッチなど）、BATTLE、DP の FLIP、プレイテンポ（ピッチ）、EXTRA MODE、マニアオプション（GAMBOL、ADD NOTES、LOUDNESS と描画の効果）がオフになります。ADD MINES、ADD LONGNOTES、SUPERLOOP はオンのまま残ります。LR2 はこれを設定に書き込みますが、ホストはコースのステージにだけ適用するので、プレイヤーの設定はコースの後に戻ります（`@be-music/player-engine/course` の `isLR2GradeCourse`、`resolveLR2GradeCoursePlaySettings`）。対象は `.lr2crs` から読んだ GRADE コースとコース作成で作った GRADE コースで、表や beatoraja の段位は対象外です。
- ステージがない、ステージの hash が不正、種類が未知のコースは読み飛ばします。

### beatoraja の `course/*.json`

`CourseData` オブジェクトの配列、または単一のオブジェクト（beatoraja の代替読み込み）です。各コースは `name`、`hash`（`md5` と `sha256` のどちらか、または両方と `title` を持つステージ）、`constraint`、`trophy`、`release` を持ちます。

- 名前がなければ `No Course Title`、タイトルのないステージは `course N` になります。
- ステージがない、またはどちらの hash もないステージを含むコースは読み飛ばします。`CourseData.validate` と同じです。
- option グループの制約があれば `kind` は `grade`、なければ `expert` です。

beatoraja の**ランダムコース**（`RandomCourseData`）は、曲データベースに対する SQL の `WHERE` 句で選んだ譜面から各ステージを抽選します。`parseBeatorajaRandomCourseData` は `name`、`stage[].sql`（`filter` として保持）、`constraint`、`rconstraint`（`distinct`）、`trophy` を読みます。譜面の抽選はホスト側の役割です。

### ナナシグルーヴ2 の `.n2x` 譜面リスト

ナナシグルーヴ2 の譜面リストは、リストの順に遊ぶ EXPERT コースとして開きます。フォルダー構成を保ってリストと譜面を一緒に読み込ませてください。[n2x の読み込みとステージの照合](./n2x-spec.ja.md)

### 難易度表のヘッダー

表のヘッダー（`header.json`）は、jbmstable-parser の読み方どおりにコースを持ちます。

- `course` がグループの配列（`Course[][]`）。グループ 1 つがコースのフォルダ 1 つになります。
- `course` が 1 グループ（`Course[]`）。
- どちらでもなければ旧形式の `grade` リスト。そのコースにはすべて `grade_mirror` と `gauge_lr2` を付けます。

コースはステージを `charts`（`sha256` を持ちうる表の要素そのもの）または `md5` から取ります。`charts` に hash のない譜面があるコースは読み飛ばします。タイトルのないステージは、beatoraja の `CourseData.validate` と同じく `course N` になります。表によっては（Stardust など）`md5` の横に、同じ順でステージの曲名を並べた `song_title` を持ちます。これは beatoraja の形式にはなく beatoraja は読みませんが、Be-Music はステージのタイトルとしてだけ読みます。タイトルはステージがライブラリにない間だけ表示されます。ヘッダーの `mode`（`beat-7k`、`popn-9k` など）が `keyMode` になります。

#### URL から表を読む

難易度表はふつう HTML ページの URL で共有され、そのページが `<meta name="bmstable" content="header.json">` でヘッダーを指しています。`fetchTableHeaderCourses(url, fetchText)` は、このページの URL か、ヘッダー JSON の URL そのものからコースを読み込みます。

```mermaid
flowchart TD
  url["表の URL"] -->|fetchText| body["レスポンス本文"]
  body -->|JSON オブジェクト| header["header.json"]
  body -->|HTML| meta["resolveTableHeaderURL<br/>(bmstable meta)"]
  meta -->|fetchText| header
  header -->|parseTableHeaderCourses| result["ラベル + コース"]
```

- `resolveTableHeaderURL(pageURL, html)` は `bmstable` の meta を探し（属性の順序、引用符、大文字小文字は問いません）、`content` をページの URL から解決します。なければ `undefined` を返します。
- ラベルはヘッダーの `name`、なければ `symbol`、それもなければ URL のホストです。コースのグループは 1 つのリストに平らにします。
- 取得するのはヘッダーだけです。`data_url` の曲リストは読みません。
- `fetchText` は呼び出し側が渡すので、モジュールはランタイム非依存のままです。ブラウザのホストは `fetch` を包み、CLI はディスクやネットワークから読めます。取得のエラーはそのまま投げ、ヘッダーのないページや JSON オブジェクトでないヘッダーは例外になります。

### beatoraja のランダムコース

beatoraja のコマンドフォルダのファイル（`folder/default.json`、`BarManager.CommandFolder`）には、**ランダムコース**（`rcourse`、[`RandomCourseData`](https://github.com/exch-bms2/beatoraja/blob/8320241d8481e0826c703878c3eba01cd81ca3e4/src/bms/player/beatoraja/select/RandomCourseData.java)）を入れられます。各ステージは譜面ではなく、楽曲データベースに対する SQL の `WHERE` 句です。ステージはコースを始めたときに抽選します。`parseBeatorajaCommandFolderFile` は、ランダムコースを持つフォルダごとに 1 グループとして `RandomCourseDefinition` に読み込みます。

```mermaid
flowchart LR
  file["folder/default.json"] -->|parseBeatorajaCommandFolderFile| rdef["RandomCourseDefinition"]
  rdef -->|"drawRandomCourse(definition, songs, random)"| def["CourseDefinition"]
  def --> play["通常のコースとして遊ぶ"]
```

- **フィルタ。** Be-Music には楽曲データベースがないので、`parseCourseChartFilter` / `evaluateCourseChartFilter` が句を読み、各譜面（`CourseChartRecord`）を SQLite の比較規則で判定します。対応するのは、比較、`AND` / `OR` / `NOT`、`IN`、`LIKE`、`BETWEEN`、`IS NULL`、四則演算で、使える列は[フィルタの列](#フィルタの列)にまとめています。beatoraja は `song` にプレイヤーの `score` と `scorelog`、それに `information` を結合するため、複数の表にある列は表名で修飾する必要があります。修飾しない `sha256`、`mode`、`notes`、`date`、`clear`、`combo`、`minbp`、`avgjudge` は SQLite にとって曖昧で、フィルタは拒否されます（`mode = 7` ではなく `song.mode = 7` と書きます）。1 つの表にしかない列は修飾なしで書けます（`playcount`、`density`）。末尾の `ORDER BY`（式または `RANDOM()`、`ASC` / `DESC`、`NULLS FIRST` / `LAST`）と `LIMIT n [OFFSET m]` / `LIMIT m, n` は抽選の前に候補を絞ります。beatoraja 自身の `folder/default.json` も MY BEST でこう書いています（`playcount > 0 ORDER BY playcount DESC LIMIT 10`）。これを適用するのは `selectCourseCharts` で、同順位は候補の順を保ち、`RANDOM()` は外から渡した `random` を使います。それ以外（未知の列、Be-Music に出どころのない列、関数、サブクエリ）は解析エラーとし、そのステージはどの譜面も選びません。beatoraja でも失敗したクエリは何も返しません。選曲画面の検索も同じフィルタを使います。`?` で始まる検索がそれです（[scene-model.ja.md](scene-model.ja.md#一覧ブラウズ)）。
- **抽選。** `drawRandomCourse(definition, candidates, random)` は `RandomCourseData.lotterySongDatas` に従います。各ステージは、フィルタが選んだ譜面（`ORDER BY` / `LIMIT` の適用後）から一様に 1 曲引きます。フィルタのないステージは、前のステージの候補から引きます（最初のステージなら全譜面から）。`distinct` があれば、引き済みの譜面は引き直します。ただし候補がすべて引き済みなら重複を許します。結果は固定のコースで、レーンオプションの制約があれば `grade`、なければ `expert` です。`random` は外から渡すので、抽選を再現できます。
- **失敗。** フィルタを解析できないステージ、または何も選ばないステージで抽選は止まり、その旨を返します（`RandomCourseDrawFailure`）。
- **抽選済みコース。** 開始画面の表示に成功した後（開始画面がない場合はプレイの読み込み後）、Web ホストは固定された抽選結果を元のフォルダー末尾に追加します。名前はローカル時刻の `<name> yyyyMMdd_HHmmss`、`release` は `false` です。PLAY と AUTO のどちらでも保持します。カーソルは新しいバーに戻り、再度開始すると再抽選せず同じステージを遊べます。全フォルダー合計で最大100件を古い順に保持し、超過時は最古のものを削除します。この履歴はセッション中のみ保持します。記録とリプレイには引き続きステージから決まるコースの識別子を使います。

### フィルタの列

フィルタは beatoraja の 3 つの表を読みます（`SQLiteSongDatabaseAccessor.getSongDatas`、[beatoraja 83574048](https://github.com/exch-bms2/beatoraja/blob/83574048ba489082eb46df7fe9806b464bf1f526/src/bms/player/beatoraja/song/SQLiteSongDatabaseAccessor.java#L344-L367)）。各列は Be-Music が譜面について知っていることから埋めます。出どころのない列は、値をこしらえずに未知の列として拒否します。

- **`song`** は譜面そのものです：`md5`、`sha256`、`title`、`subtitle`、`artist`、`subartist`、`genre`、`tag`、`path`、`level`、`difficulty`、`mode`、`notes`、`minbpm`、`maxbpm`、`length`、`judge`、`feature`、`content`。ない文字列の列は `''`、ない数値は 0 と読みます。beatoraja の `SongData` が保存する値と同じです。
- **`score`** は、有効な判定ルールセット（Play options → Judgment windows）での、その譜面のプレイヤーのベストレコードです。選曲画面に出る記録と同じものです（`createCourseChartScore`）。beatoraja はこれを `LEFT OUTER JOIN` で結合するので、未プレイの譜面は `score` の列がすべて NULL です。`score.clear < 5` はそれを除き、`score.clear IS NULL OR score.clear < 5` は含めます。
- **`information`** は譜面の楽曲情報（`SongInformation`）で、フィルタが初めて読んだときに譜面から求めます。

| 列                                                 | Be-Music での出どころ                                                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `score.clear`                                      | ベストランプを beatoraja の `ClearType` で表した値（`beatorajaClearType`）：NO PLAY 0、FAILED 1、ASSIST EASY 2、LIGHT ASSIST EASY 3、EASY 4、NORMAL 5、HARD 6、EX HARD 7、FULL COMBO 8、PERFECT 9、MAX 10 |
| `score.exscore`                                    | ベスト EX スコア。Be-Music 独自の列です（beatoraja は判定数を持ちます）                                                                                                                                   |
| `score.combo`                                      | ベストの最大コンボ                                                                                                                                                                                        |
| `score.minbp`                                      | 最小 BP                                                                                                                                                                                                   |
| `score.playcount`                                  | 記録が数えたプレイ回数                                                                                                                                                                                    |
| `score.notes`                                      | 譜面のノーツ数                                                                                                                                                                                            |
| `score.sha256`                                     | 記録のある譜面の SHA-256                                                                                                                                                                                  |
| `information.n` / `ln`                             | 鍵盤のタップ / ロングノーツ。CN と HCN は終端も数えます（`BMSModelUtils.getTotalNotes` と同じ）                                                                                                           |
| `information.s` / `ls`                             | スクラッチで同じもの                                                                                                                                                                                      |
| `information.total`                                | beatoraja がプレイで使う TOTAL：`#TOTAL`、bmson の `total` は既定値に対する百分率、なければノーツ数から求める beatoraja の既定値（`BMSPlayerRule.validate`）                                              |
| `information.density`、`peakdensity`、`enddensity` | 平均・最大・終盤の密度（`computeBeatorajaChartDensityValues`、`SongInformation` に準拠）                                                                                                                  |
| `information.mainbpm`                              | 判定ノーツが最も多く置かれた BPM（`resolveChartMainBPM`）                                                                                                                                                 |
| `information.sha256`                               | 譜面の SHA-256                                                                                                                                                                                            |

出どころがないため拒否する列：`song.folder`、`stagefile`、`banner`、`backbmp`、`preview`、`parent`、`date`、`favorite`、`adddate`、`charthash`。`score.mode`、判定数（`epg`、`lpg`、`egr`、`lgr`、`egd`、`lgd`、`ebd`、`lbd`、`epr`、`lpr`、`ems`、`lms`）、`avgjudge`、`clearcount`、`trophy`、`ghost`、`option`、`seed`、`random`、`date`、`state`、`scorehash`。`information.distribution`、`speedchange`、`lanenotes`。そして `scorelog` の列すべて（Be-Music は記録更新の履歴を持ちません）。選曲画面の検索は譜面をハッシュしないので、そこでは `md5` と `sha256` は `''` と読みます。

## NONSTOP コース

LR2 の NONSTOP コース（`.lr2crs` の type 1）は、ステージごとには遊びません。LR2 の譜面読み込みが全ステージ（最大 5）を 1 本の譜面につなぎ、1 回のプレイとして遊びます（[`ParseBMSFile`](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L25680)、`LR2body.exe` 0x4b0690）。LR2 互換の配置は BMS のステージを受け入れます。intended の配置は bmson と BMS/bmson 混在のコースにも対応します。この節はステージの配置と結合を扱います。結合した譜面はブラウザのプレイヤーで遊べます（[player-browser.ja.md](player-browser.ja.md)）。 LRX のステージだけのコース（plugout の NONSTOP）は、ノーツごとの音の値、チェインノーツ、見えないノーツを保った 1 本の LRX 譜面につなぎ、ロングノーツは CN にします。LRX は BMS・bmson と混ぜられず（`lrx-mixed`）、ステージはすべて同じレーン構成である必要があります（`lrx-layout-mismatch`）。

**つなぎ方。** 最後以外の各ステージは、次のステージへのつなぎ方を持ちます。コースのハッシュの先頭 10 文字（`courseKeys`、`0`〜`5`）に保存されており、`parseLR2NonstopConnections` が `CourseDefinition.connections` に読み込みます。

| 数字 | つなぎ方   | その後の配置                                                       | 音                                        |
| ---- | ---------- | ------------------------------------------------------------------ | ----------------------------------------- |
| 0    | `fade`     | 次の先頭ノーツを 0.5 小節以内に詰める                              | 10 秒でフェードアウト、5 秒でフェードイン |
| 1    | `fade-fit` | `fade` と同じ。次のステージをこのステージの最終 BPM に合わせて変速 | 5 秒でフェードイン                        |
| 2    | `cut`      | `fade` と同じ                                                      | 0.2 秒で切り替え                          |
| 3    | `cut-fit`  | `cut` と同じ。変速あり                                             | 0.2 秒で切り替え                          |
| 4    | `blank1`   | 1.5 小節以内に詰める                                               | 5 秒でフェードイン                        |
| 5    | `blank2`   | 詰めず、5 秒を超える間を空ける                                     | なし                                      |

**配置**（`planNonstopCourse`。ステージの譜面は `createNonstopStageTiming` で読みます）：

```mermaid
flowchart LR
  last["ステージ k の最後のノーツ"] --> line["最も近い小節線<br/>（境界）"]
  line --> start["ステージ k+1 は<br/>境界から始まる"]
  start --> cut["先頭ノーツが近づくまで<br/>頭の小節を詰める"]
  cut --> shift["詰めた小節ぶん<br/>前へずらす"]
```

- ステージは、最後の可視ノーツに最も近い小節線で次へ渡します。等距離なら前の小節線です（[L26432-L26458](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26432-L26458)）。`blank2` の後は、そこから 5 秒を超えた最初の小節線で渡します。
- 次のステージはその小節線から始まります。先頭ノーツが小節線から 0.5 小節以上離れている間、頭の小節を詰めます（バイナリの比較は `>=` で、OpenLR2 は `>` と読んでいます）。`blank1` の後は 1.5 小節を超える間、`blank2` の後は詰めません（[L26888-L26960](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26888-L26960)）。その後、詰めた小節の時間ぶんステージを前へずらします。
- `-fit` のつなぎ方の後は、前のステージの最終 BPM をこのステージの `#BPM` で割った比でステージを変速します。LR2 はキー音のピッチもこの比で変えます。
- LR2 が 32 ビットの float で持つ位置は、同じように丸めます。OpenLR2 は前のステージの最終小節の時刻を整数に切り捨てていますが、バイナリは float のままです。

**LR2 の配置。** `planNonstopCourse(..., { placement: 'lr2' })` は、不具合と思われる挙動も含めてバイナリのとおりに配置します。LR2 はステージを詰めた後で `lastMeasure` を更新しません。そのため 3 ステージ目以降は、前のステージを詰める**前**の小節線から始まります。時間の起点は、前のステージの詰め量だけ、このステージの BPM と第 0 小節の長さで先へ延び、その後に両方の詰め量で詰められます。テンポと小節長が一定なら意図どおりの配置と一致し、先頭の小節が違うときは（前の詰め量 × その差）だけずれます。この配置では先頭ノーツも LR2 の読み込みどおりに取ります。ファイル順で最初の可視ノーツを取り、それより後の行にあるオブジェクトでさらに下げます。`#RANDOM` などの制御構文の中にある行は、この計算に含めません。既定の `'intended'` は、各ステージを前のステージが置かれた位置から始め、最初の可視ノーツを使います。

**結合**（`stitchNonstopCourse`）。配置したステージを 1 本の譜面にまとめ、エンジンは 1 本の譜面として遊びます。

- **時間基準のスクロール。** LR2 は NONSTOP のプレイを時間に比例してスクロールさせます（BPM 150 で一定、[L26529](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26529)、[L27067](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27067)）。そこで結合後の譜面は BPM 150 で進めます。各オブジェクトは、自分のステージのタイミング（と FIT）が示す時刻に、1 小節の 1/9600（約 0.17 ms）単位で置きます。
- **担当区間。** 各ステージは、前の境界から自分の境界までの時間を受け持ちます。その区間にある小節線（先頭ノーツに最も近いものから）が結合後の小節になり、区間内の STOP がスクロールを止めます。ノーツ、不可視ノーツ、地雷、BGM、BGA は、どこに落ちてもその位置に置きます。
- **別のステージのオブジェクトがある STOP。**別のステージの STOP の途中に来るオブジェクトも、本来の時刻のまま置きます。そのオブジェクトの直前でスクロールを譜面の最小単位 2 つ分（約 0.3 ms）だけ進め、そこから STOP を続けます。STOP の長さの合計は変わりません。2 つのステージの STOP が重なるときは、1 つの STOP にまとめます。bmson で出力するとき、STOP の始まりで終わるロングノーツは、STOP の後ではなくその位置で終わります。譜面の最小単位に満たないほど短く、始点と終点が STOP と同じ位置になるロングノーツは、BMS で出力するときと同じくタップになります。
- **つなぎ目。** 後のステージのノーツが、前のステージの最後のノーツの頭より 0.1 秒を超えて前に来る場合、または 0.1 秒以内で前のステージも同じ時間帯に同じレーンを使っている場合、そのノーツは BGM にします。こうして BGM にしたロングノーツは、頭の音だけを残します（[L26988-L27010](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26988-L27010)）。LR2 と同じく、単独のノーツとロングノーツの頭だけをここで数えます。
- **別のステージのロングノーツの途中にあるノーツ。**同じレーンで別のステージのロングノーツが続いている間に始まるノーツは、譜面に入れません。判定もせず、数えず、音も鳴らしません。LR2 のレーンは、前のノーツが終わった後に始まるノーツだけを受け付けます（[L27439-L27469](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27439-L27469)）[R]。同じステージのロングノーツに隠れるノーツも、単独で遊ぶときと同じく外します（[player 仕様 — 重複ノート](./player-spec.ja.md#重複ノート)）。bmson のステージでは、そのノーツを背景音として鳴らします。
- **拡張 BGA リソース。** EXBMP のみのファイル名と BGA 切り出しの依存先を、元の ID・ファイル名が同じでもステージ別の ID で保持します。`assetPath` で画像パスを変換し、切り出し元の参照・座標・配置を新しい ID に引き継ぎます。ステージの `bmpKeys` には依存先の ID も含みます。依存先は再帰を使わず循環参照にも対応してたどり、BMS の ID 空間を超える場合は `id-space` で結合に失敗します。bmson 混在出力では内部の長い ID を保持します。EXBMP の色指定は保持しますが、透過色の描画は別途未対応です。
- **BGA の透明度。** 非ゼロの16進値を持つ `0B`〜`0E` イベントは、結合後の譜面でも配置した時刻を保ちます。各ステージの所有区間は、そのステージで有効な値から始めます。切り詰めた先頭区間の指定も引き継ぎ、指定のないステージは不透明に戻し、前のステージの末尾指定が次の状態を変えないようにします。`map.stages[].bgaOpacity` は FIT と STOP を反映した結合後の時刻でステージ別の履歴を保持し、ホストが各ステージの画像をクロスフェードするときに使えます。透明度指定がないステージではこのフィールドを省略します。Browser の Native・Canvas・LR2・beatoraja は、表示中の各ステージについてこの履歴を個別に参照し、各面の透明度にステージのクロスフェード率とスキンの透明度を掛けます。
- **キー。** 全ステージのキー音、BGA、STOP のキーを、1 つの base-62 の空間（`#BASE 62`）に振り直します。BMS 出力で持てるのは 1 種類あたり 3843 個までです。これを超える BMS だけのコースを bmson として結合し、bmson を含む出力と同じく必要に応じて長い IR キーを使います。キー音の多い譜面を 4、5 曲つなぐとよく超えます（7 鍵の譜面はキー音を 800〜1,300 個ほど使うことが多い）。BMS の地雷は値をダメージとして保持し、bmson 出力では地雷ごとのダメージを明示します。
- **判定ランクと TOTAL。** 結合後の譜面は最初のステージの `#RANK` で始まり、`#TOTAL` を宣言した最後のステージの値を使います。LR2 は TOTAL をステージごとに上書きします。`lr2` と `beatoraja` では、後のステージでそのステージの `#RANK` に切り替わります（`map.stageRanks`、次項）。beatoraja に NONSTOP はなく、コースの各ステージをその譜面自身のランクで判定するためです。`placement: 'lr2'` では、LR2 と同じ時刻に、その `#RANK` に対する beatoraja の判定幅へ切り替えます。`plugout` は最初のステージの判定幅のままで、DX Mode の判定幅は固定です。
- **後のステージの判定ランク**（`resolveNonstopStageRanks`）。LR2 のローダーは、後のステージの `#RANK` をそのステージの始まりにオブジェクトとして置きます（[L26301-L26313](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26301-L26313)）。このオブジェクトはステージを切り詰めるときにほかのオブジェクトと一緒に前へずれ、プレイのループがそこに来ると判定幅を設定します（[L12831-L12877](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12831-L12877)、`LR2body.exe` 0x42be2f）。`placement: 'lr2'` ではそのとおり、ステージ自身の時刻 0 で切り替えます。この時刻は前のステージの最後のノーツより何小節も前になることがあります。`#RANK` のないステージでは、それまでのランクのままです。判定幅は LR2 の NONSTOP 専用の表（`resolveLR2NonstopRankWindowsMs`）から取ります。この表は譜面の開始時の表（0x4b5835）と VERY HARD（PGREAT ±12 / GREAT ±24 / GOOD ±60 ms。開始時は ±8 / ±24 / ±40）と HARD（GOOD ±80 ms。開始時は ±60）で違います。既定の `'intended'` の配置では、前のステージの最後のノーツとそのステージの最初のノーツの中間で、その `#RANK` で始まる譜面と同じ判定幅に切り替えます。`#RANK` のないステージは NORMAL として扱います。
- **BPM 表示**（`resolveNonstopTempo`、`nonstopBPMAt`）。結合後の譜面は 150 BPM で進みますが、LR2 は各ステージ自身の BPM を表示します。ローダーは後のステージの `#BPM` を（FIT の倍率を掛けて）ステージの始まりに BPM オブジェクトとして置き（[L26257-L26273](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26257-L26273)）、プレイのループの BPM オブジェクトが表示を変えます（[L12717-L12724](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12717-L12724)）。`map.tempo` がこの表示を持ちます。既定では各ステージの BPM をそのステージの担当区間で出します。`placement: 'lr2'` では LR2 のイベント順どおりです（後のステージの `#BPM` はステージの時刻 0 から。最後のステージ以外では、最終小節線から後の BPM 変化を捨てます。[L26970-L26976](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L26970-L26976)）。その横に出す最低・最高の BPM も `map.tempo` の値で（ブラウザ版プレーヤーの `resolveShownBPMRange`）、譜面がスクロールする 150 BPM ではありません。LR2 はどちらも選曲一覧の項目から読みます（番号 290 と 291、OpenLR2 `LR2f.cpp` [L624-L629](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L624-L629)）。NONSTOP コースの項目がそこに何を持つかは確かめていません。
- **ホスト向けの情報。** 結果のマップは各ステージについて次を返します：キー（ステージ別の音のバスと BGA レイヤー用）、担当区間、つなぎ方に応じた音のフェードと 3 秒の BGA クロスフェード、LR2 がステージの切り替わりを知らせるか（BLANK でつないだときだけ）。さらに BPM 表示（`tempo`）と判定ランクの切り替え（`stageRanks`）を返します。`stageRanks` はエンジンの `stageRanks` オプションに渡します。リプレイは `chart.judgeRank.stageRanks` として記録するので、リプレイと再シミュレーションでも同じ判定幅で判定します。`assetPath` で、ホストは各ステージのファイルパス（`wav`、画像と動画の `bmp`、`soundfont`）に接頭辞を付けられます。各ステージの `#BACKBMP` は `assetPath` を通して `map.stages[].backBMP` に入り、結合後の譜面自体の `#BACKBMP` は最初のステージのものです。ブラウザのプレイ画面は表示中のステージのものを出します。LR2 スキンは知らせるステージ（BLANK でつないだとき）に合わせて切り替え、スキンは一度だけ設定されるため、あり / なしの op（194 / 195）は最初のステージのままです。beatoraja スキンは各ステージの区間の始まりで切り替えます。`#BACKBMP` のないステージでは何も出しません。各ステージの `#STAGEFILE` と `#BANNER` も同じく `assetPath` を通し、`#PLAYLEVEL` と `#DIFFICULTY` とともに `map.stages[].stageFile`・`banner`・`playLevel`・`difficulty` に入ります。結合後の譜面自体のものは最初のステージのもので、決定画面とプレイ画面は、最初のステージをもとに作る NONSTOP の項目と同じくそれを表示します（[#1073](https://github.com/nulltask/be-music/issues/1073)）。LR2 の読み込みは結合のあいだこれらを読まない（OpenLR2 の `ParseBMSFile` は `#PLAYLEVEL` を鍵盤数の判定にだけ読む）[R] ので、どのステージの値も出典のものではありません。画面はステージごとに切り替えません。
- **各ステージ自身の規則。**結合後の譜面でも、ステージ単体と同じ挙動を保ちます。
  - bmson で出力するとき、BMS ステージのキーサウンドは同じスロットを鳴らし直すと頭から再生し直し（スロットごとに 1 音）、レイヤー画像の黒は透過します（`prepared.wavSourceFormat` / `bmpSourceFormat`）。
  - `#DEFEXRANK` は BMS で出力するときも適用します。最初のステージの値は結合後の譜面の値になり、後のステージの値は `bms-exrank` として切り替わります。
  - ステージの窓内にある `#EXRANKxx` の変更（チャンネル `A0`）は `map.stageRanks` の `bms-exrank-change` になり、単体の譜面と同じく `lr2` ルールセットだけが適用します。既定では各変更はその時刻（ステージ自身の切り替えより前ならその切り替え時刻）から次のステージの切り替えまで有効です。`placement: 'lr2'` ではその時刻のままです。
  - ステージの窓内にある 97 / 98 の音量変化を保ち、後のステージは単体のときの音量（窓の前の最後の自分の変化、なければ最大音量）で始まります。
  - ステージの窓内にある `#SCROLL` と `#SPEED` の変化（チャンネル `SC` / `SP`、bmson の `scroll_events`）をその時刻のまま保ち、後のステージは 1 から始まります。SPEED の値は窓の終わりの直前（1 ms 前）まで保ち、結合後の譜面が次のステージの値へ補間で変わっていかないようにします。最初に SPEED を設定するステージでも、その最初の値が開始位置から効き、それより前のステージは 1 のままです。どちらも LR2 は読まないので beatoraja に合わせます。結合後の譜面は時間基準で流れるので、各値はその時間基準のスクロールに対して、ステージ単体のときと同じ倍率で効きます。
  - 各ステージの地雷はそのステージの `#WAV00` で爆発音を鳴らします（`map.landmineSampleKeys`、エンジンの `landmineSampleKeys`）。`#WAV00` のないステージでは鳴りません。LR2 自体はシステム音（サウンドセットの `#MINE`、OpenLR2 [L7437-L7454](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L7437-L7454)）を鳴らすため、`#WAV00` は単体の譜面と同じく beatoraja に合わせます。
  - ステージの窓内（`placement: 'lr2'` では窓の終わりより前）にある負の BPM による逆走は、その位置の `#BPMxx -150` になります。LR2 はそこから後のステージも含めてプレイの終わりまでイベントの処理を止める（[L12610](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12610)、[L12717-L12723](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12717-L12723)）ため、ステージ単体と同じく、判定対象のノーツがすべてその前になければ失敗になります。以前の結合規則では、その後のノーツ・BGM・STOP を通常どおり結合します。
  - ステージの[ポーションとダミーノーツ](./research/kaleidbeat-extensions.ja.md#ポーションノート)を残し、ポーションの回復量もそのまま保ちます。
  - BMD のステージの[シンセサイザー音](./research/kaleidbeat-extensions.ja.md#長さとテンポ)が、そのステージだけを遊ぶときと同じように鳴ります。1 つのスロットを音の長さごとに結合後のスロットに分け、ステージでの長さ、ボイス、SoundFont を持たせます（[`prepared.wavSynthesis`](./json-spec.ja.md#シンセサイザー音)）。地雷のダメージも保ちます。譜面はダメージを base-62 で書きます。
- **ステージの譜面のフィールド。** 譜面のすべてのフィールドに、結合後の譜面でどう扱うかの規則があります（`stitched-fields.ts`）。規則のないフィールドがあるとコンパイルできません。ステージのノートのフィールドにも同じように規則があります。コースのノートは、種類、時刻、ロングノート種別、ダメージ、回復量、音がステージ単体のときと同じです。ロングノートの終端の音は終端の音のままで、離したときに鳴り、単独のノートにはなりません。引き継がないのは、判定のない `17` / `27` の FREE ZONE のノートだけです。結合後の譜面は、最初のステージの `#TITLEIMAGE`・`#LOADINGFILE`・`#READYFILE` も使います。コースでは項目やテーマが決めるもの、つまりプレビュー、コメント、譜面独自の決定音とリザルト音、`#CHARFILE`、`#BGAOVERFLOW` は引き継ぎません。
- **鍵盤数の違うステージ。** 鍵盤数が混在するコース（5 鍵と 7 鍵、SP と DP）は拒否せずに結合します。各ステージのノートはチャンネルをそのまま保つので、結合後の譜面はすべてのノートが収まるレイアウトになり（5 鍵と 7 鍵なら 7 鍵、7 鍵と 14 鍵なら 14 鍵、5 鍵と 10 鍵なら 10 鍵）、どのノートも叩けます。LR2 もこうしたコースを拒否しません。コースメーカーは 1 曲目と同じ鍵盤数の譜面しか受け付けませんが（[L12222](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12222)）[R]、ローダーは何も確かめません。コースの `line` を鍵盤数として 1 度だけ取り（[L25734](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L25734) [R]、`LR2body.exe` 0x4b0728 [D]）、全ステージのノートをそれぞれのレーンに入れてすべて数え（[L27432-L27445](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L27432-L27445)）[R]、20 レーンすべてを判定します（[L12935-L12941](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12935-L12941)）[R]。スキンとキー設定は `line` に従います（`Main.cpp` [L843-L850](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/Main.cpp#L843-L850)）[R]。そのため 5 鍵のコースでは、5 鍵用スキンは 7 鍵ステージの 6・7 鍵目を描かず、キーも割り当てないので、そのノートは数えられたうえで必ず見逃しになります。Be-Music はどちらの配置でもこれを再現せず、レイアウトの決定に `line` も使いません。`line` がステージより広いコース（5 鍵のステージだけで `line` が 7）は、Be-Music では 5 鍵、LR2 では 7 鍵で遊ぶことになります。これは Be-Music の方針です（[#1073](https://github.com/nulltask/be-music/issues/1073)）。一致が必要なのは `generic-*` レイアウトと LRX のレーン種別だけです（`generic-layout-mismatch`、`lrx-layout-mismatch`）。
- **フットペダル。** チャンネル 26 をフットペダルとするステージは、結合後の譜面にほかの 2P 側のノートがなければ、bmson に結合したときもペダルのままです。あれば、ふつうの DP 譜面と同じく 26 は 2P 側のスクラッチになります。チャンネル 17 がフットペダルかどうかは譜面のパスだけで決まりますが（[KaleidBeat の拡張](./research/kaleidbeat-extensions.ja.md#キーモードとフットペダル)）、結合後の譜面はステージのパスを持ちません。そのためこうしたステージの 17 は FREE ZONE としてプレイし、到達しなかったステージでも FREE ZONE として数えます。これは Be-Music の方針です。
- **未対応。** あるステージのオブジェクトが別のステージの STOP 中に鳴るときのスクロール。オブジェクトは、STOP の始まりから本来の時刻まで、判定ラインの上に止まって見えます。

**bmson のステージ。** `placement: 'intended'` で1つでも bmson のステージを含むコースは、BMS と混在する場合も bmson の IR 譜面として出力します。LR2 の配置では bmson を拒否します。元の音声のスライス座標、継続フラグ、ロングノート種別、不可視キーサウンド、地雷ダメージ、BGA レイヤーを保持します。FIT 後も元の音声座標を保ち、ピッチ維持再生では伸縮済みバッファーの座標へ変換します。各ステージの判定ランクの単位（生の `judge_rank` は `bmson`、BMS `#RANK` は `chart`、`#DEFEXRANK` は `bms-exrank`）を LR2 と beatoraja が適用します。最後のステージの TOTAL も絶対値・百分率の単位を保ちます。コースの識別子には元のステージのフィンガープリントを使います。リプレイには結合に使った規則の版（`NONSTOP_STITCH_VERSION`）が入り、別の版のリプレイは受け付けません。[ADR 0017](./adr/0017-bmson-nonstop.ja.md) を参照してください。

**処理の流れ**（`prepareNonstopCourse`、`resolveNonstopRun`、`buildNonstopCourseReplay`）。ホストが遊ぶためにコースを結合するときも、Scoreboard が確かめるためにプレイの結合譜面を作り直すときも、同じ手順を使います。そのため、遊んだ譜面について両者の結果が一致します。

```mermaid
flowchart TD
  charts["読み込んだままのステージの譜面"] --> resolve["制御構文を解決<br/>（抽選、または記録した抽選結果）"]
  resolve --> ln["applyCourseLongNoteConstraint"]
  ln --> stitch["stitchNonstopCourse"]
  stitch --> play["結合した譜面を遊ぶ"]
  play --> run["resolveNonstopRun"]
  run --> log["buildNonstopCourseReplay"]
```

- `prepareNonstopCourse(stages, options)` は、各ステージの譜面の `#RANDOM` / `#SWITCH` を解決し（ステージに `randomDraws` があればそれで、なければ `random` で抽選）、コースのロングノート制約を適用し、つなぎ方・配置・結合規則のバージョンでステージを結合します。ホストのアセットの扱いは `assetPath` で渡します。`assetPath` は遊ぶ形のステージの譜面を受け取ります。解決できないステージの譜面は `stage-chart` として断ります。
- 最初のステージの先頭にノートがあるコースは、ほかの譜面と同じく空の小節から始まります（[0 小節目のノート](./play-options-modifiers.ja.md#0-小節目のノート)）。プレイヤーは空の小節を結合した譜面から求めます。そのため、最初の拍の BPM 変化でヘッダーの BPM が置き換わるステージでは、置き換わった後の BPM で進みます。`.pms` のステージのチャンネル `17` のノートだけでは、空の小節を置きません。以降のステージの前には置きません。LR2 でも、時刻 0 にオブジェクトがあるのは最初のステージだけです。
- `resolveNonstopRun(course, replay)` はプレイの `nonstop` の記録を返します。譜面のつなぎ方、各ステージがプレイのどこにあったか（とその抽選結果）、各ノーツのステージです。
- `buildNonstopCourseReplay(definition, course, replay)` はコースのリプレイを作ります。結合したプレイ、そこから切り出した到達済みの各ステージ（譜面で名前を付けます。ホストが渡す題名とファイルのハッシュ、読み込んだままの譜面のフィンガープリント）、たどり着かなかった各ステージ（遊ぶ形の譜面の情報付き）です。

## ステージを探す

`resolveCourseStages(course, lookup)` は各ステージを手元の譜面に対応させます。ステージが SHA-256 を持てば SHA-256 で、なければ MD5 で照合します。beatoraja の `TableBar` と同じです。両方を持つステージは、SHA-256 に一致する譜面がなければ MD5 で探し直します。ステージが欠けたコースも一覧には出しますが `playable` にはなりません。LR2 はそのステージを「この曲を所持していません」と表示し、beatoraja はコースを開始しません。`path` だけを持つステージ（ホストが譜面を見つけられなかった `.n2x` のステージ）は欠けたステージです。

## コースを作る

LR2 では、選曲画面で自分の EXPERT・NONSTOP・GRADE コースを作れます（[L12148-L12269](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L12148-L12269)、[L11063-L11137](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11063-L11137)）。作ったコースは `.lr2crs` ではなく LR2 のデータベースに保存されます。`@be-music/player-engine/course` は、その規則を純粋関数として持ちます。

```mermaid
stateDiagram-v2
    [*] --> 選曲中
    選曲中 --> 作成中: NEW COURSE バー
    作成中 --> 作成中: 曲を決定（追加）
    作成中 --> 作成中: 最後の曲を外す
    作成中 --> 選曲中: 確定（保存）
    作成中 --> 選曲中: 取り消し
```

- **曲の追加。** `appendCourseDraftStage` は `CourseDraft` の末尾に曲を足します。曲は 5 曲まで（`LR2_COURSE_MAKER_MAX_STAGES`）で、すべて 1 曲目と同じキーモードである必要があり、譜面の MD5 で記録します。同じ曲を 2 回入れても構いません。`removeLastCourseDraftStage` は、LR2 の右クリックと同じく最後の曲を外します。
- **保存。** `finishCourseDraft` は、作成中のコースを `parseLR2CourseFile` が読み戻すのと同じ形の `CourseDefinition` にします。NONSTOP コースには、ステージ 1-5 の後ろに既定のつなぎ方（LR2 のボタン 268）が入ります。GRADE コースは LR2 の段位として読みます（`grade`、`gauge_lr2`）。作ったコースはランキング対象外（`release: false`）で始まります。LR2 は `ir = 0` で登録し（[L17588-L17603](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L17588-L17603)）、beatoraja のコースエディタも新しいコースを `release = false` で始めるため、プレイヤーが IR に登録する（下記）までそのプレイは Scoreboard に載りません。
- **ハッシュ。** `buildLR2CourseHash` は、LR2 の 32 文字のヘッダー（ステージ 1-10 それぞれの後のつなぎ方を `0`-`5` で、10 文字目に種類、残りは 0）と各ステージの MD5 を書きます。LR2 は 28-31 文字目にプレイヤーのパスワードの MD5 の先頭 4 文字を入れますが、ブラウザにはパスワードがないので `0` のままです。
- **編集。** `withNonstopConnection` は、あるステージの後のつなぎ方を変えます（LR2 のボタン 240-248。`stepLR2NonstopConnection` の順に、右半分で +1、左半分で -1 進みます）。LR2 はコースの長さにかかわらず、ステージ 1-9 のつなぎ方を持ちます。`CourseDefinition.connections` は、最後を除くすべてのステージの後のつなぎ方を持ち、プレイにも編集にもこれを使います。ハッシュに入るのは先頭の 10 個なので、12 ステージ以上のコースには `connections` だけが持つつなぎ方があります。
- **縛り。** LR2 のコース作成には縛りを設定する手段がありません（オプション禁止のボタンは実装されませんでした）。そのため、作ったコースは `defaultCourseMakerConstraints` の縛りになります（GRADE は LR2 の段位としてレーンオプションなし・LR2 ゲージ、ほかは縛りなし）。ホストが beatoraja のコースエディタのように縛りを設定することもできます。作成中は `CourseDraft.constraints`、作った後は `withCourseConstraints` で、グループごとに 1 つに正規化します。
- **IR フラグ。** LR2 はコースを IR 対象にするかどうかを `.lr2crs` ではなく、コースのテーブルの `ir` 列に持ちます（[L19281-L19283](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L19281-L19283)）。`LR2.exe` は取り込むコースをすべて `ir = 1` で登録し、ゲーム内で作ったコースは `ir = 0` で始まります。Be-Music ではこのフラグをコースの `release`（beatoraja の「公開するかどうか」。コースリザルトを IR に送るかどうかだけを決めます）とするので、登録したコースのプレイは、ほかの `release` のコースと同じく Scoreboard に送られます。
  - テキスト 183 は選んだバーのフラグを `ON` か `OFF` で表します（`optionstr.csv` の `#COURSE_IR,OFF,ON`、[L8406](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L8406)）。LR2 はどのバーでも設定するので、曲バー、フォルダバー、NEW COURSE、RANDOM MIX では `OFF` です。`resolveLR2CourseIRText`（`@be-music/skin-lr2/state`）。
  - ボタン 253 は選んだコースを登録します。未登録のコースではクリックでフラグを立てて `option_change` を鳴らし、登録済みのコースではセル 1 を描いて何もしません（[L11141-L11153](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11141-L11153)）。LR2 と同じく一方向で、一度立てたフラグは戻せません。セルは `resolveLR2CourseIRButtonState`、登録は `CourseMaker.releaseCourse` で、プレイヤー自身のコースだけが対象です（ファイルや表から読んだコースは対象外です）。
  - 登録したコースは読み取り専用になります。LR2 は `ir = 1` を `courseReadOnly` として読み（[L18078-L18080](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18078-L18080)）、`WriteCourse` はすぐに戻り（[L17580-L17584](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L17580-L17584)）、ボタン 240-248 はロックされます（[L11126-L11129](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11126-L11129)）。`CourseMaker.isReadOnly` がそれを表し、`stepConnection` と `setCourseConstraints` はそのコースを拒むので、ランキングのキー（コースのフィンガープリント）になるステージ・つなぎ方・縛りは変わりません。名前の変更（テキスト 170）と削除（ボタン 233）は、LR2 の `ChangeCourseTitle` と `DeleteCourse` と同じくできます。名前はフィンガープリントに含まれません。登録した RANDOM MIX はプレイヤーのコースになり、次の抽選でも残ります。
  - フラグはプレイヤーのコースとともに保存します。フラグなしで保存されたコース（フラグを保存する前のもの）は未登録として読み戻すので、プレイヤーが登録しない限りコースが読み取り専用になることはありません。
- **共有。** `serializeLR2CourseFile` は、コースを UTF-8 の `.lr2crs` に書きます。`parseLR2CourseFile` で読み戻すと同じコースになりますが、この形式には縛りと `release` を書く場所がありません（どのコースもランキング対象として読み戻されます）。`serializeBeatorajaCourseFile` は両方を残したまま beatoraja の `course/*.json` を書きます（beatoraja にない NONSTOP コースは含めません）。Options → Course → **My courses…** の `.lr2crs` 書き出しは、各コースの先頭 5 ステージ（LR2 が遊ぶもの）だけを書きます（`maxStages`）。プレイヤーのコースは IndexedDB にすべてのステージを保存して `maxStages: Infinity` で読み戻し、NONSTOP コースでは LR2 のコースハッシュが持つ 10 個を超えるつなぎ方も保存します。

`CourseMaker`（`@be-music/player-browser/collection`）は、ホストのためにプレイヤーのコースと作成中のコースを持ちます。`resolveCourseMakerFolders` は、LR2 と同じくそれらを並べます。種類ごとにコースフォルダが 1 つあり、その中にコースが並んで、その後に NEW COURSE バーと、EXPERT と NONSTOP では [RANDOM MIX](#random-mix) バーが来ます。

## RANDOM MIX

LR2 の RANDOM MIX バーは、レベル・BPM・ステージ数からライブラリのコースを抽選して、そのまま遊ばせます（[L8709-L8775](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L8709-L8775)、[L18387-L18474](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18387-L18474)、LR2 beta3 の `history.txt`「ランダムコースオプションについて」）。LR2 は EXPERT と NONSTOP のコースフォルダの NEW COURSE の後に置き、GRADE には置きません（[L18168-L18191](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L18168-L18191)）。`drawLR2RandomMix`（`@be-music/player-engine/course`）はこの抽選を純粋関数にしたものです。乱数は `random` として受け取るので、同じ乱数なら同じコースになります。

```mermaid
flowchart TD
    count[ステージ数を決める] --> first[1 曲目を抽選]
    first -->|なし| fail[コースなし]
    first --> window[許容 BPM を決める]
    window --> rest[各フォルダーから 1 譜面]
    rest --> prefer[好みのレベルに合わせる]
    prefer --> course[RANDOM MIX のコース]
```

- **設定。** `LR2RandomMixSettings` は LR2 の `config.course` の値で、選曲画面のボタン 260-266 で変え、テキスト 190-196 に出します（[L11155-L11222](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L11155-L11222)、[L6153-L6218](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L6153-L6218)）。`stepLR2RandomMixSetting` は LR2 の `ButtonByInput` と同じく両端で折り返します。レベルと BPM の制限は 0 で制限なしです。

  | ボタン | 設定                         | 範囲             | 既定 | テキスト | 0 のとき   | それ以外  |
  | ------ | ---------------------------- | ---------------- | ---- | -------- | ---------- | --------- |
  | 260    | `preferredLevel`（FAVORITE） | 0-99             | 0    | 190      | `OFF`      | `LEVEL n` |
  | 261    | `maxLevel`                   | 0-99             | 0    | 191      | `NO LIMIT` | `LEVEL n` |
  | 262    | `minLevel`                   | 0-99             | 0    | 192      | `NO LIMIT` | `LEVEL n` |
  | 263    | `bpmRange`                   | 0-99             | 10   | 193      | `NO LIMIT` | `+- nBPM` |
  | 264    | `maxBPM`                     | 0-990（10 刻み） | 0    | 194      | `NO LIMIT` | `n BPM`   |
  | 265    | `minBPM`                     | 0-990（10 刻み） | 0    | 195      | `NO LIMIT` | `n BPM`   |
  | 266    | `stageCount`                 | 0-5              | 5    | 196      | `RANDOM`   | `n STAGE` |

- **抽選。** 最小レベルが最大レベルより大きい、または最小 BPM が最大 BPM より大きいときは、両方が設定されていれば先に入れ替え、入れ替えたまま残します（`resolveLR2RandomMixSettings`。LR2 も設定に書き戻します）。1 曲目は、そのキーモードでレベルの制限内、最小・最大 BPM が BPM の制限内の譜面です。BPM の範囲を設定しているときは、BPM が変わらない譜面に限ります。2 曲目以降は、レベルの制限内で、1 曲目の最大 BPM から範囲の幅（BPM の制限と重なる部分）に入る譜面を 1 つの乱順で並べて選びます。それまでのステージと同じ曲フォルダの譜面は飛ばすので、コースが指定より短くなることがあります。好みのレベルがあると、選んだ譜面を、同じフォルダ・キーモードでレベルの制限内にあり、そのレベルに最も近い譜面に置き換えます。その譜面の BPM は確かめ直しません。1 曲目が見つからなければ何も抽選しません。
- **コース。** 抽選したコースは、プレイヤーが作ったコースと同じ形で、名前は `RANDOM MIX`、キーモードは 1 曲目のもの、ランキング対象外（`release: false`。LR2 の `ir = 0`）です。NONSTOP では、すべてのステージの後に既定のつなぎ方（ボタン 268）が入ります。`CourseMaker.drawRandomMix` はそれをフォルダのいちばん新しいコースとし、そのフォルダの前回の抽選と置き換えます。LR2 が `RANDOM MIX` の行を消して入れ直すのと同じで、次に抽選するまで自分の記録とリプレイを持ちます。LR2 は前回の抽選を名前で探すので、プレイヤーが「RANDOM MIX」と名付けたコースも消してしまいます。Be-Music はどのコースが抽選したものかを覚えておき、名前を変えた抽選はプレイヤーのコースとして次の抽選でも残します。
- **キーモード。** `drawLR2RandomMix` は選曲画面のキーフィルタのキーモードで抽選します（`resolveLR2RandomMixKeyMode`）。ALL では LR2 の `CreateRandomCourse` と同じく 7 です。プレイヤーの RANDOM MIX バーは、代わりに[ダイアログ](#random-mix-のダイアログ)で選んだキーモードを使います。

LR2 の動作で分からないところと、Be-Music の読み方：

- LR2 は SQLite の `random()`（曲の順）と DxLib の `GetRand`（ランダムなステージ数）で抽選します。`random` はその両方の代わりです。抽選では、ステージ数（ランダムのとき）、1 曲目の順、2 曲目以降の順の順に使います。好みのレベルが同じ譜面の間では、SQLite の行の順の代わりにライブラリの譜面の順を使います。
- 2 曲目以降もキーモードで絞ります。LR2 の 2 つ目のクエリも同じ `mode` の条件を読むためです。
- LR2 は好みのレベルをキーモードごと（`optimumlevel_5/7/9/10/14`）に持ちますが、どのキーモードでも 7 鍵のものしか読みません。Be-Music は値を 1 つだけ持ち、すべてのキーモードで使います。
- LR2 は `defaultgauge`（テキスト 199）をコースの書き込みに渡しますが、どこにも書きません。Be-Music の抽選には既定のゲージがありません。
- LR2 はコースのハッシュにプレイヤーのパスワードの MD5 の先頭 4 文字を入れます。ブラウザにはパスワードがないので、ここで作るほかのコースと同じく `0` のままです。
- LR2 はすぐにプレイを始めます。Be-Music はほかのコースと同じく先に決定画面を出し、1 曲目が見つからないときはステータス行に知らせます（LR2 は何もしません）。

### RANDOM MIX のダイアログ

LR2 は `config.course` の値だけで RANDOM MIX を抽選します。Be-Music は先に尋ねます。RANDOM MIX バーを決定するとダイアログ（`promptRandomMixConditions`、app-play の `ui/random-mix-dialog.ts`）が開き、OK を押すと条件に合う譜面から抽選を始めます。条件は `RandomMixConditions`（`@be-music/player-engine/course`）です。

- **キー：** ライブラリにあるキーモードから 1 つ選びます。LR2 は選曲画面のキーフィルタの 1 つのキーモードで抽選し、コースは 1 つのレーン配置で遊ぶ（NONSTOP は 1 つにつないだ譜面になる）ため、EXPERT でも NONSTOP でも 1 つだけ選びます。以前は複数選べ、1 曲目のキーモードを残りのステージにも使っていましたが、条件に合う譜面の数に 1 回の抽選では届かない譜面まで数え、譜面の少ないキーモードで 1 曲目を引くと指定より短いコースになっていました。
- **絞り込み：** プレイレベルの範囲（最小が最大より大きければ入れ替えます。空欄は制限なし）か、`#DIFFICULTY`（BEGINNER、NORMAL、HYPER、ANOTHER、INSANE）。**#DIFFICULTY がない譜面は推定する**（既定で ON）では、`#DIFFICULTY` を持たない譜面を、選曲画面と同じくライブラリが推定した難易度で絞り込みます（`@be-music/player-scene-model` の `resolveLibraryChartDifficulty`）。名前から推定し、なければ beatoraja と同じくノーツ数から推定します（[BMS の仕様](./bms-spec.ja.md)を参照）。OFF では、そうした譜面は合いません。
- **曲数：** 1-99、または無限。NONSTOP も 1-99 ですが、無限は選べません。始める前に抽選して 1 本の譜面につなぐためです。EXPERT で無限を選んだまま NONSTOP を開くと 5 曲として読みます（`resolveRandomMixCount`）。以前の版では NONSTOP は 5 曲まででした。
- **抽選の設定：** LR2 の好みのレベル、BPM の範囲、最大 / 最小 BPM（ボタン 260、263-265）。Options → Course → **My courses…** でも設定できます。NONSTOP では、各ステージの後のつなぎ方（ボタン 268）も設定できます。**BPM が途中で変わる譜面も選ぶ**（既定で ON。`allowBPMChanges`）は LR2 と異なります。LR2 は BPM の範囲を設定していると、1 曲目を BPM が変わらない譜面からしか選びません。ON では 1 曲目も BPM が変わる譜面を選べ、BPM の制限と範囲は譜面の最大 BPM で判定します（LR2 も BPM の範囲は 1 曲目の最大 BPM を中心にします）。OFF では LR2 の規則どおりです。

ダイアログは、前回閉じたときの値で開きます。OK で閉じたかどうかは問いません（コースと一緒に IndexedDB に保存します。`normalizeRandomMixConditions`）。ライブラリにあるキーモードだけを並べ、条件に合う譜面の数を出し、1 つもなければ OK を押せません。この数は BPM を読みません（読むには全譜面を解決する必要があるためです）。そこで OK を押したときに、条件に合う譜面のうち抽選の設定で 1 曲目にできるものがあるかを確かめます（`hasRandomMixFirstStage`。最大 / 最小 BPM が効き、BPM が途中で変わる譜面を選ばない設定で BPM の範囲を設定していると、1 曲目は BPM が変わらない譜面に限られます）。1 つもなければダイアログを閉じずに、そう伝えます。この確認がないと、BPM が途中で変わる譜面を選ばない設定では、BPM が変わる譜面ばかりに絞り込んだ抽選（ANOTHER や INSANE ではよくあります）が何も始まりません。LR2 のレベルの制限とステージ数（ボタン 261、262、266）はダイアログのものに替わりました。LR2 スキンでは今も変えたり表示したりできますが、抽選では読まず、My courses にも並べません。

```mermaid
flowchart TD
    bar[RANDOM MIX バー] --> dialog[ダイアログ]
    dialog -->|キャンセル| select[選曲画面]
    dialog -->|OK| pool[条件に合う譜面]
    pool --> run[1 回分を抽選して遊ぶ]
    run --> result[コースの結果]
    result --> save[保存ダイアログ]
    save --> select
    run -->|決定画面で戻る| select
```

- **抽選**（`drawRandomMixStage`）は 1 ステージずつ選びます。条件に合う譜面をランダムな順にたどり、上の LR2 の規則（BPM の制限、BPM の範囲があるときの 1 曲目の BPM 固定、2 曲目以降の 1 曲目まわりの BPM の幅、同じ曲フォルダは 1 回まで）を満たす最初の譜面を取り、好みのレベルを当てはめます。どの選び方も、規則を満たす譜面の中から等しい確率で選びます（LR2 の 1 つの乱順と同じです）。偶然は `random` だけなので、同じ乱数なら同じ抽選になります。譜面の BPM はたどったときに初めて読み、ファイルのハッシュ（ステージは MD5 で表します）は選んだときに初めて計算するので、ライブラリがどれだけ大きくても抽選の手間は変わりません。以前はバーを決定すると、ライブラリの全譜面のファイルをハッシュし、全譜面のテンポを一度に解決していたので、大きなライブラリではページが固まりました。
- **無限：** 終わりのないラン（`endless` の `CourseRun`）には最後のステージがありません。ホストはランが次のステージに来たときに抽選し（`appendStage`）、さらに 1 つ先も抽選しておきます。スキンはそれを次のステージとして並べるので、どのステージも FINAL STAGE になりません。ランはステージで落ちるか、中断すると終わります。条件に合う譜面の曲フォルダをすべて使い切ったら、直前のフォルダ以外をもう一度使えるようにします。
- **残すかどうか：** 曲数を決めたランは、曲数にかかわらずフォルダのいちばん新しいコースとして残します（上の項目を参照）。以前の版は LR2 のコースが遊ぶ 5 曲以下のランだけを残していましたが、今はプレイヤーのコースにすべてのステージを保存します。無限のランは最後のステージがないので残しません。バーに並ばないので、そのランはコースの記録を残さず、リプレイのスロットにも保存しません。コースのリプレイは自動保存し、ほかのランと同じくランキング対象外（`release: false`）として Scoreboard に送ります。コースのリプレイには遊んだステージが入るので、決まったコースとして再生・再シミュレーションできます。
- **コースの結果：** スキンはコースのステージを決まった行数で並べます（LR2 はテキスト 150-154、beatoraja は文字列 150-159）。ランのコースの結果で行数より多くのステージがあるときは、最後のステージがいちばん下の行に来るまで 2 秒ごとに 1 ステージずつ上へスクロールし、そこからまたステージ 1 から表示します（`@be-music/player-scene-model` の `scrollCourseStages`）。こうしてすべてのステージを順に表示します。組み込みスキン（Synesthesia と Plain）は、コースのカードにすべてのステージを通常の高さで並べます。カードからはみ出したステージは、行を詰めて押し込む代わりに、最後のステージがいちばん下に来るまでなめらかに上へスクロールし、止まってからフェードアウトし、ステージ 1 でフェードインして最初に戻ります（`@be-music/player-skin-sdk` の `resolveResultCourseScroll`）。
- **1 回ずつ：** ランの結果からは、ほかのコースと同じく選曲画面に戻ります。バーをもう一度決定すると、新しく抽選します。以前のダイアログは何回続けて遊ぶかも尋ね、結果を閉じたところで次のランを始めていました。そのため結果から選曲画面に戻れず（AUTO のランは決定画面も自動で進みます）、この設定はなくしました。保存されていた `loops` は、条件を読み込むときに捨てます。

### RANDOM MIX を保存する

RANDOM MIX のランが終わり（完走しても、EXPERT のステージで ESC を押すか NONSTOP のランを ESC で結果にして途中でやめても）、コースの結果を閉じると、選曲画面に保存ダイアログが開きます（`promptRandomMixSave`、app-play の `ui/random-mix-save-dialog.ts`）。決定画面で戻ったときは何も遊んでいないので、何も尋ねません。ダイアログには次が出ます。

- **コース名：** ランが終わったときのローカルの日付と時刻（`YYYY-MM-DD HH:mm`、`formatRandomMixSaveName`）。プレイヤーは変更でき、空欄ならこの名前で保存します。
- **ステージ：** 抽選したすべてのステージを、コースの結果と同じ順に並べます。途中でやめたランでは、届かなかったステージも並べます。無限のランは遊んだステージを並べます。
- **開始時の設定：** ランを抽選した設定（コースの種類、キー、レベルの範囲または難易度、曲数、抽選の設定、NONSTOP のつなぎ方、BPM が途中で変わる譜面も選んだか）。読み取り専用です。変えても抽選したステージは変わらないので、次のランのために RANDOM MIX のダイアログで変えます。

**保存** は、ランのコースをプレイヤーのコースとして残します（`CourseMaker.saveRandomMix`）。フォルダのいちばん新しいコースとして残した抽選は、名前を変え、名前にかかわらず次の抽選で置き換わらなくなります。無限のランのステージは、その種類のいちばん新しいコースとして加わります。**保存しない**（または Escape）では抽選をそのままにし、次の抽選で置き換わります。

```mermaid
flowchart TD
    run[RANDOM MIX のラン] -->|完走または途中でやめる| result[コースの結果]
    result --> select[選曲画面]
    select --> dialog[保存ダイアログ]
    dialog -->|保存| own[プレイヤーのコース]
    dialog -->|保存しない| draw[次の抽選で置き換わる]
```

## コースのステージを遊ぶ

ホストはコースを 1 ステージずつ遊び、それぞれに `PlayerOptions.course` を渡します。中身は、コースの `kind`、コースの `gaugeSet`（`gauge_*` 制約）と `judge` 制約（`no-good` / `no-great`）、前のステージが残した状態を表す `carryIn`（最初のステージにはなし）です。ステージはこのオブジェクトをそのままリプレイの `play.course` に記録するので、ログは単体で再生・再シミュレーションできます。

各ステージの遊び方はコースの制約で決まります。この規則は `@be-music/player-engine/course` にあります。

- `resolveCourseStageSettings` はコースから `PlayerOptions.course`（種類、ゲージの組、判定の制約）を読みます。
- `resolveCourseLaneOptions` は beatoraja の `MusicSelector` と同じくレーンオプションを制限します。`grade` は両サイドと DP の FLIP をオフにし、`grade_mirror` は 1P の MIRROR を残してそのとき 2P も MIRROR、FLIP をオンにします（ほかの選択ではすべてオフ）。`grade_random` は各サイドのランダム系を残します。
- `isCourseHiSpeedLocked` は `no_speed` を読みます。
- `applyCourseLongNoteConstraint` は、ロングノートのモードを決めていないステージの譜面にコースの `ln` / `cn` / `hcn` を与えます。それでもモードが決まらない譜面には、NONSTOP コースでもプレイヤーの [LN MODE](./play-options-modifiers.ja.md#ln-mode) を適用します。
- `resolveCourseLongNoteOverride` は、この 3 つの制約のどれかがあるコースで [Long Note Override](./play-options-modifiers.ja.md#long-note-override) を AUTO にし、コースの種別を保ちます。
- LR2 の GRADE コースでは LR2 のリセットも加わります（`resolveLR2GradeCoursePlaySettings`。[LR2 の `.lr2crs`](#lr2-の-lr2crs) を参照）。

```mermaid
flowchart LR
  s1["ステージ 1<br/>ゲージ 100、コンボ 0"] -->|"results.course + gauge.final"| s2["ステージ 2<br/>carryIn"]
  s2 --> s3["ステージ 3<br/>carryIn"]
  s1 -. "ゲージが尽きた" .-> f["コース FAILED"]
```

### コース用のゲージ

コースのステージは、単曲用のゲージではなく、ルールセットのコース用ゲージで遊びます。プレイヤーが選ぶのは引き続き単曲用のゲージで、各ルールセットがそれを自分のコース用ゲージに対応付けます。

**`lr2`**（OpenLR2 `LR2f.cpp` L27707-L27790）は、コースの種類でゲージの系統を選びます。どのコース用ゲージも 100 から始まり、2% の下限がなく、2 を下回ると 0 に固定され、32% 未満では BAD / POOR / 空 POOR のダメージが ×0.6 になります。

| 種類                   | 選択         | ゲージ                        | PG / GR / GD           | BD / POOR / 空 POOR                        |
| ---------------------- | ------------ | ----------------------------- | ---------------------- | ------------------------------------------ |
| grade                  | GROOVE、EASY | `GRADE`                       | +0.1 / +0.1 / +0.04    | −2 / −3 / −2                               |
| grade                  | HARD         | `GRADE-HARD`                  | +0.1 / +0.1 / +0.04    | −6 / −10 / −2、HARD のダメージ倍率を掛ける |
| grade、expert、nonstop | DEATH        | `GRADE-DEATH`、`COURSE-DEATH` | 0 / 0 / 0              | −100 / −100 / 0                            |
| expert、nonstop        | GROOVE       | `COURSE`                      | +0.1 / +0.1 / +0.04    | −1.5 / −2 / −1.5                           |
| expert、nonstop        | EASY         | `COURSE-EASY`                 | +0.12 / +0.12 / +0.048 | −1.2 / −1.6 / −1.2                         |
| expert、nonstop        | HARD         | `COURSE-HARD`                 | +0.1 / +0.1 / +0.05    | −6 / −10 / −2、HARD のダメージ倍率を掛ける |

P-ATTACK はどのコースでも、G-ATTACK は EXPERT と NONSTOP で、自身のゲージのまま遊びます。段位コースの G-ATTACK は `GRADE` で遊びます。

**`beatoraja`** は、どのコースも段位ゲージで遊びます（`GrooveGauge.create`）。GROOVE と EASY は `CLASS`、HARD は `EXCLASS`、EX-HARD と DEATH は `EXHARDCLASS` に対応します。ゲージの表の組はコースの `gauge_*` 制約で決まり、なければプレイモードで決まります（5 / 10 鍵は `5k`、PMS は `9k`、24 / 48 鍵と汎用鍵盤は `24k`、それ以外は `7k`）。どれも 100 から始まり、TOTAL による補正はありません。**`dx`** には公表された段位ゲージがないので、beatoraja のものを使います。

**`plugout`** は plugout4 -ARCADE EDITION- に従います。EXPERT と NONSTOP のコースは NORMAL と EASY のダメージをステージごとのノーツ数で変え、段位コースはゲージの値で変えたうえで、ゲージが尽きると 24 ライフで続けます。plugout のコースゲージはどれも 100 から始まり、回復せず、0 より上でクリアです。表は [ADR 0044](./adr/0044-plugout-ruleset.ja.md#コースゲージ) にあります。

lr2oraja と LR2oraja Endless Dream は、beatoraja の `GAUGE_LR2` の段位ゲージに LR2 の死亡ラインと被ダメージ軽減の境目を加えてコースを遊びます。これらの規則との比較と、Be-Music が従わない理由は [lr2oraja のコース](./research/lr2oraja-courses.ja.md)にまとめています。

### 判定の制約

`no_good` は GOOD の判定幅を GREAT と同じにし、`no_great` は GREAT と GOOD の判定幅を PGREAT と同じにします。すべての判定幅の表に適用します（beatoraja の `JudgeManager` L175-L184 が判定幅の倍率を 0 にし、`JudgeWindowRule.create` が内側の判定幅より狭くなった判定幅を内側に合わせて広げるため）。この制約の下では、残った判定幅のすぐ外側の押下は BAD になります。どのルールセットでも適用します。

### 引き継ぐ状態

- **ゲージ**：次のステージは、前のステージが終わったときのゲージ値（`results.native.gauge.final`）から始まります。`resolveCourseStageStartGauge`（`@be-music/player-engine/replay`）は、エンジンが動く前にステージのコース用ゲージと開始値を返すので、ホストはステージの READY の段階からそのゲージを表示し、結果のグラフもそこから始められます。
- **コースのコンボ**：各ステージは LR2 や beatoraja と同じく自分のコンボと最大コンボを持ち、それとは別に、ステージをまたいで続き、ステージのコンボと同じところで切れるコース全体のコンボを持ちます（`PlayerSummary.course`、`results.*.course`）。次のステージはそのコンボとコースの最大コンボを引き継ぎます。

### ゲージが尽きたら終わる

サバイバル系のゲージが尽きるとその場でプレイを終える（`PlayerOptions.endOnFailure`、既定は `true`）ので、コースのステージもゲージが尽きた時点で終わり、コースは不合格になります。ゲージを尽きさせた判定が、最後に数える判定です。

ESC で投げたステージはクリアになりません。そのあとどうなるかは、ステージの失敗判定と同じく、コースゲージ自身の規則で決まります（`courseGoesOnAfterGivingUp`。ほかの参照元のゲージは参照元の規則を保ちます。#1171）。ここは LR2 と beatoraja で異なります。

| コースゲージ                                            | ステージを投げたあと                                                                                                                                                                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LR2                                                     | ゲージが 2 % 以上残り、そのステージで GOOD 以上の判定があれば、投げた時点のゲージのまま次のステージへ進みます（`LR2body.exe`）。遊ばなかったステージがあるので、コースのランプは最後に FAILED になります。それ以外はそこで終わります。 |
| beatoraja の段位ゲージ（それを使う DX Mode のコースも） | コースを落ちたプレイとして終えます。`BMSPlayer.stopPlay` がステージを失敗にしてゲージの記録を譜面の終わりまで 0 で埋め、`MusicResult` はゲージが 0 以下のコースを終えます [V]。                                                        |
| plugout                                                 | コースを落ちたプレイとして終えます。plugout には従う情報がないので、Be-Music の選択です。                                                                                                                                              |

終わりのないラン（1 ステージずつ抽選する RANDOM MIX）は、ESC が止める手段なので、投げると必ず終わります。LR2 のゲージで、GOOD 以上の判定があるステージを投げたときは、`LR2body.exe` と同じく、先にそのステージの結果を FAILED として表示します。そのあとコースが続くか終わるかは問いません（`givenUpCourseStageShowsResult`）。**Skip stage results** をオンにしているときは、ほかのステージの結果と同じく表示しません。ほかの参照元のゲージのときと、GOOD 以上の判定がないステージのときは、ステージの結果を出さず、すぐに次のステージかコースの結果を表示します。beatoraja のゲージで出さないのは Be-Music の控えめな選択で、確かめた画面の流れが LR2 のものだけだからです。LR2 が保存せずに選曲画面へ戻る場合（GOOD 以上の判定がないステージ）、Be-Music はランを終えて落ちたプレイとして残します。AUTO とリプレイ以外のプレイはすべて残すためです。

```mermaid
flowchart TD
  esc(["コースのステージで ESC"]) --> source{"コースゲージの参照元"}
  source -- "LR2" --> judged{"GOOD 以上あり"}
  source -- "段位ゲージ、plugout" --> fail["コースの結果：FAILED"]
  judged -- "はい" --> stage["ステージの結果：FAILED"]
  judged -- "いいえ" --> fail
  stage --> holds{"ゲージ 2 % 以上、\n次のステージあり"}
  holds -- "はい" --> next["残ったゲージで次のステージ"]
  holds -- "いいえ" --> fail
  next --> lamp["最後にコースのランプは FAILED"]
```

ステージの全ノートを判定したあとの ESC は、beatoraja の `BMSPlayer.stopPlay` と同じく、ステージを完了してコースを進めます。NONSTOP では最終ステージの最後のノートを判定したあとに限ります。

コースのステージは単曲のプレイとしてランキングに載せられません。`checkReplayEligibility` は `course-stage` として `unranked` の印を付け、Scoreboard はそのプレイを順位付けせずに保存します。

### コースのプレイ

`CourseRun`（`@be-music/player-engine/course`）は EXPERT や GRADE のコースの 1 回のプレイです。NONSTOP コースは代わりに 1 本につないだ譜面として遊びます（[NONSTOP コース](#nonstop-コース)）。ホストはコースの定義と各ステージの譜面を渡します。ステージはホスト自身のエントリ（曲のエントリや譜面ファイルなど、`chart` と `chartPath` を持つもの）で、コースが遊ぶ形の譜面にして返します。ランタイムに依存しないので、どのホストも同じ規則でコースを遊べます。

```mermaid
stateDiagram-v2
    [*] --> ステージ: nextStage
    ステージ --> ステージ: recordStage（続く）
    ステージ --> 終了: recordStage（ゲージが尽きた・最後のステージ）
    ステージ --> ステージ: giveUp（続く）
    ステージ --> 終了: giveUp（コース終了）
    終了 --> [*]: buildReplay
```

- `nextStage` は次のステージを決めます。コースのロングノート制約を適用した譜面、引き継ぎ状態を入れた `PlayerOptions.course`、ハイスピードを固定するかどうかです。`playSettings` は、プレイヤーの選択の代わりにそのステージで使う設定を返します（`resolveCourseStagePlaySettings`。コースが許すレーンオプション、次に LR2 の GRADE コースのリセット）。
- `recordStage` はステージのリプレイを記録し、コースが続くかどうかを返します（`goesOnAfter` で先に確かめられます）。`giveUp` は ESC で中断したステージを失敗として記録し、コースが続くかを返します（`goesOnAfterGivingUp` で事前に確認できます）。
- `playSeconds` はステージのプレイ時間を、実際に遊んだ秒数で合計します。テンポを変えると譜面上の時間とは異なります（`chartToPlaySeconds`）。投げたステージは投げたところまでです（`resolveGivenUpPlaySeconds`）。`stageExtras` は、ホストが各ステージについて残したもの（結果のグラフなど）を持ちます。
- `buildReplay` はコースのリプレイを書きます。遊んだステージに続けて、たどり着かなかった各ステージを、譜面の情報、ファイルのハッシュ、譜面のフィンガープリントとともに並べます。

コースのリプレイも同じ流れで再生します。ブラウザープレイヤーはログと見つかった譜面からコースを組み直し（`courseFromReplay`）、各ステージは記録されたリプレイを再生して、何も記録しない再生中のプレイの代わりにそのリプレイをコースに記録します。記録されたプレイが止まったところで止まり、何も残しません。[リプレイ — コースのリプレイを再生する](./replay.ja.md#コースのリプレイを再生する) を参照してください。

### コースの結果

コースの結果はステージを合計し（[リプレイ — コースのリプレイ](./replay.ja.md#コースのリプレイ) を参照）、そのうえで次を決めます。

- **ランプ**：ゲージが尽きて終わったステージがあるか、到達しなかったステージがあれば FAILED。コースの最大コンボがコースの全ノートに届いていれば（LR2 と beatoraja と同じく Σ ノート数 == コースの最大コンボ。`#CONDITIONAL` ブロックを持つステージは[プレイしたノーツ](./research/kaleidbeat-extensions.ja.md#conditional)を数えます）FULL COMBO、GOOD がなければ PERFECT、PGREAT だけなら MAX（LR2 と DX Mode は FULL COMBO、plugout は PERFECT が上限）。それ以外はゲージのランプです。LR2 はプレイヤーの選んだゲージに従い（EASY → EASY、HARD・P-ATTACK・G-ATTACK → HARD、それ以外は NORMAL。LR2 が HARD を出すのは HARD 系のゲージだけなので、DEATH でのクリアは NORMAL です。LR2body.exe の `CheckCourseClear`）、beatoraja と DX Mode は段位ゲージに（`CLASS` は NORMAL、`EXCLASS` は HARD、`EXHARDCLASS` は EX-HARD）、plugout は自身のゲージに従います。LR2 は GRADE コースの開始時に EASY と G-ATTACK を GROOVE に戻すので、そこでは NORMAL になります。LR2 のコース用ゲージでちょうど `2%` で終えたプレイは、フルコンボのときだけクリアです。
- **BP**（`missCount`）：BAD・POOR・空 POOR（LR2 も空 POOR を POOR の数に足すので BP に含まれます）に、未到達のステージを含め判定されなかったノートをすべて加えます（LR2 の `CheckCourseClear`、beatoraja の `MusicResult`）。`#CONDITIONAL` ブロックを持つステージでは、採った枝のノートのうち判定されなかったものを数えます。LR2 のコースは、判定されなかったノートがないときだけクリアになります。
- **トロフィー**（beatoraja の `GradeBar.getTrophy`）：クリアしたコースで、`missRate` ≥ BP × 100 / ノート数、かつ `scoreRate` ≤ EX スコア × 100 / (2 × ノート数) を満たす最後のトロフィー。

ランプと BP は、どのプレイのランプも決める定義のうちコースの規則と BP です（`@be-music/player-engine/ruleset` の `resolveCourseClearLamp`、`resolveMissCount`）。ホストはプレイの自己ベストを、そのプレイを判定したルールセットで保ちます（`resolveCoursePlayedRuleset`。ステージごとに違うプレイは記録しません）。規則は `@be-music/player-engine/records` にあります。`courseRunRecordPlay` はプレイが記録に残すものを読み、`courseRunKeepsRecord` はオートプレイ、テンポを変えたプレイ、アシストを使ったステージのあるプレイ（[ADR 0031](./adr/0031-assist-record-policy.ja.md)）、bmson の TOTAL 0 で回復が止まったプレイ（[ADR 0030](./adr/0030-bmson-zero-total.ja.md)）を除き、`mergeCourseStageRecord` は LR2 と同じく EXPERT / GRADE のステージをその譜面の記録に反映します（最高の EX スコア・最大コンボ・最少の BP と、FULL COMBO 以上のランプ。クリアランプとプレイ回数は更新しません）。

結合では、CN・HCN を含む BMS だけのコースも内部 bmson に変換し、各ロングノートのステージ固有モードを保持します。明示的 LNMODE と HDX LONGMODE の両方が対象です。[ADR 0027](./adr/0027-hdx-long-note-modes.ja.md) を参照してください。譜面もコースもモードを指定しないステージのロングノートは、結合後の譜面がどちらの形式でも、モードを持たないままにします。プレイヤーの LN MODE が変えるのはこのノートだけで、ほかのノートは変わりません。ステージを 1 曲ずつ遊ぶときと同じです。[ADR 0063](./adr/0063-long-note-kinds.ja.md#nonstop-コース) を参照してください。

## プレイヤーの段位

Be-Music はプレイヤーの **段位** を保持します。GRADE コースをクリアした最高の段位で、判定ルールセットとキーモードごとに 1 つです。LR2 もキーモードごとに段位を 1 つ持ちます（`grade_7` … `grade_9`）が、LR2 も beatoraja もコースのクリアから段位を設定せず、スキンにも出しません。そのため、コースと段位の対応は Be-Music 独自です。根拠は[調査 — プレイヤーの段位](./research/dan-rank.ja.md)を参照してください。

```mermaid
flowchart TD
  run["コースの実行が終わる"] --> keeps{"自己ベストを残すか"}
  keeps -->|いいえ| none["段位なし"]
  keeps -->|はい| grade{"GRADE でクリアしたか"}
  grade -->|いいえ| none
  grade -->|はい| name{"名前が段位を表すか"}
  name -->|いいえ| none
  name -->|はい| mode{"キーモードが分かるか"}
  mode -->|いいえ| none
  mode -->|はい| keep["高いほうの段位を保持<br/>（ルールセット、キーモード）"]
```

- **数える実行。** 自己ベストを残す実行（`resolveCourseBestRecordUpdate`。オートプレイでなく、テンポを変えておらず、アシストを使ったステージがなく、全ステージを 1 つのルールセットで判定したもの）のうち、GRADE コースをクリアしたもの（FAILED 以外のランプ）。EXPERT と NONSTOP のコースは、名前にかかわらず何も認定しません。
- **何段か。** コース名から読みます（`@be-music/player-engine/records` の `resolveCourseDanRank`）。NFKC 正規化のあと、Overjoy、発狂（または `insane`）と皆伝か段、皆伝、中伝、段（`初段`、`七段`、`7段`、`7th dan`）、級（`十級`、`1st kyu`）の順に読みます。段位認定の「段位」は段ではありません。何も表さない名前は何も認定しません。
- **カスタムコース。** 段位はタイトルから推定したローカルの進捗表示です。コースの出典や認定の正当性は確認しません。異なる GRADE コースでもタイトルから同じ段位を読み取れば、同じルールセット・キーモードの記録に反映されます。複数の候補がある場合は上記の認識順を適用します。
- **段位表**（`DAN_RANKS`）。低い順に 十級 … 一級、初段 … 十段、中伝、皆伝、発狂初段 … 発狂十段、発狂皆伝、Overjoy。高い段位が低い段位を置き換え、低い段位のクリアでは変わりません。
- **キーモード。** コースが指定するもの（LR2 の `line`、表の `mode`）、なければ全ステージの譜面に共通するもの（`resolveDanCourseKeyMode`）。ステージごとに違うコースは段位を残しません。
- **新しいプレイだけ。** 段位はこれから遊ぶ実行から決まります。以前に残したコースの記録から段位を導き直すことはしません。

Web プレイヤーは段位を `localStorage`（`be-music.dan-ranks`、キーは `<ruleset>:<keyMode>`）に保存します。保存がないか読めないときは段位なしとして読みます。Be-Music Skin は選曲画面で `frame.danRanks` として受け取り、組み込みの Plain スキンはヘッダに出します（`7K 七段 · 14K 初段`）。段位を出す LR2 の op も beatoraja のプロパティもないので、LR2 と beatoraja のテーマは出しません。
