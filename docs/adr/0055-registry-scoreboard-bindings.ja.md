[English](./0055-registry-scoreboard-bindings.md)

# Registry と Scoreboard を、方向ごとに 1 本の型付きバインディングでつなぐ

## 背景

Be-Music Registry は譜面、コース、難易度表を公開し、Be-Music Scoreboard は同じ譜面とコースのプレイを順位付けします。どちらも譜面を譜面 fingerprint で、コースをコース fingerprint で識別します（[Be-Music Fingerprint 仕様](../fingerprint-spec.ja.md)）。そのため、片方の訪問者が知りたいこと（譜面の入手先や、どれだけ遊ばれているか）を、もう片方が持っています。

これまでも、それぞれの Worker は相手をバインドし、1 種類ずつ呼び出していました。Registry は、自分が配布していない譜面のコースステージについて、譜面 fingerprint を Scoreboard に問い合わせていました（`ScoreboardCharts`）。Scoreboard は、プレイヤーの購読を Registry に中継し、作者ページ用にカタログの譜面を読んでいました（`RegistryLibrary`）。インターフェイスは双方が別々に宣言していました。また Registry は、Scoreboard のホストを自分のホストから推測してリンクしていました。`workers.dev` ではホストが親ドメインを共有しないため、この推測は外れます（[サービスと環境](../services.ja.md)）。[Registry 仕様](../registry-spec.ja.md) には、Registry が配布していない譜面をどう引くかが未決事項として残っていました。

## 決定

方向ごとにサービスバインディングを 1 本ずつに保ち、既存のエントリポイントを、公開ページに必要な範囲まで広げます。

- **Registry は `ScoreboardCharts` に問い合わせる**: ファイルハッシュからの譜面 fingerprint（`chartFingerprints`）、公開中の譜面が分類されている chartset（BMS Search の作品。`chartsets`）、ページがある各譜面を LR2 で何人が遊んだか（`chartSummaries`。公開一覧に載るまでは 0）。
- **Scoreboard は `RegistryLibrary` に問い合わせる**: 購読と `chartStatsPage` に加え、譜面を配布している公開楽曲（`chartTracks`）、Web プレイヤーが譜面を一覧に出すための最新の公開リリースのカタログエントリー（`chartEntries`）、Registry が読んだファイルがどの譜面かをファイルハッシュで引く問い合わせ（`chartFiles`）、コース fingerprint が一致する公開コース（`coursesByFingerprint`）、Registry が公開している難易度表（`publishedTables`）、その表のファイル（`fetch`。`/tables/{slug}/`、`header.json`、`data.json` に限る）。

```mermaid
flowchart LR
  subgraph Registry
    RL[RegistryLibrary]
    RP[ページ]
  end
  subgraph Scoreboard
    SC[ScoreboardCharts]
    SP[ページと cron]
  end
  RP -- 作品・集計・ハッシュ --> SC
  SP -- 楽曲・譜面ファイル・コース・難易度表 --> RL
```

楽曲・コース・難易度表の名前を返す呼び出しは、答える側の公開ページがすでに見せている情報しか返しません。仮登録の譜面、非公開・限定公開・保留・取り下げ済みのリリース、停止中の Publisher は含めません。次の 2 つはもう少し広く答えます。`chartFiles` が除くのは非公開・保留・取り下げ済みのリリースだけで、コースや難易度表のために特定したファイルからも答えます。`chartSummaries` は仮登録の譜面に 0 を返します。両方のインターフェイス（`RegistryLibraryAPI`、`ScoreboardChartsAPI`）と、境界を越える値の型は `@be-music/registry-schema` で宣言します。これにより、片方の変更はもう片方の型チェックで検出できます。1 回の呼び出しで受け付ける譜面 fingerprint は `MAX_BINDING_FINGERPRINTS` 件までで、形式に合わないものは捨てます（`bindingFingerprints`）。ファイルハッシュで引く呼び出しは `MAX_BINDING_HASHES` 件までです（`bindingHashes`）。

2 つの Worker は別々にデプロイされます。そのため、あとから追加したメソッドは、呼び出す側のバインディングでは省略可能として扱います。ページは `askBinding` を通して問い合わせます。`askBinding` は、バインディングやメソッドがない場合、呼び出しが失敗した場合、`BINDING_TIMEOUT_MS` を超えた場合に空の値を返します。相手の Worker が応答しなくても、ページは失敗せず、待ち時間もこの上限を超えません。

相手へのリンクは、設定した origin から作ります。Registry では `SCOREBOARD_ORIGIN`、Scoreboard では `REGISTRY_ORIGIN` です。設定がなければ、これまでどおりリクエストのホストから導きます。

受け取った情報の使い方は次のとおりです。

- **Scoreboard の譜面ページとコースページ**: Registry で公開されている楽曲やコースを、ほかのサイトより先に表示します。プレイから名前がわからない譜面は、Registry のタイトルとアーティストで表示します。プレイから得た名前があれば、そちらを優先します。
- **Registry の楽曲ページ**: Scoreboard にページがある譜面について、ランキングへリンクし、プレイ人数を表示します。譜面がそろって 1 つの作品に分類されていれば、その作品も表示します。コースページからは、コースのランキング、NONSTOP コースの LR2 配置でのランキング、Scoreboard にページがある各ステージの譜面へリンクします。誰もプレイしていない譜面には Scoreboard のページがないため、リンクしません。Scoreboard が応答しないときも、譜面へのリンクは出しません。
- **Registry の楽曲に作品を記録する**（`tracks.chartset_id`）: 1 時間ごとの処理で、最後に問い合わせてから最も時間の経った楽曲を Scoreboard に問い合わせ、各楽曲を週に 1 回確かめ直します。ドラフトのページには、その作品と、Registry にある同じ作品のほかの楽曲を表示します。[Registry 仕様](../registry-spec.ja.md) §5.2 のとおり、これは候補の提示に限ります。chartset で楽曲の所有権や権限を決めることはなく、楽曲どうしを自動で統合することもありません。
- **Scoreboard はプレイヤーが申告した譜面ファイルを Registry で確かめる**: クライアントは遊んだファイルのハッシュを申告するだけですが、Registry はファイルそのものからハッシュと譜面 fingerprint を計算します。そのため、Registry の答えをプレイヤーの申告より優先します（[Be-Music Scoreboard](../scoreboard.ja.md) 7 節）。`chartFiles` が Scoreboard に問い合わせ返すことはありません。
- **Scoreboard は Registry の難易度表も追う**: 固定のリストに加え、Registry の表を `registry-{slug}` という ID で追います。1 時間ごとの cron で古くなった表を 1 つ読み直します。Registry の表はバインディング経由で読むので、プレビューのホストが Cloudflare Access の内側にあっても読めます。Registry が公開をやめた表は削除しますが、Registry が一覧に応答したときに限ります。

## 結果

- 実行時には、引き続き 2 つの Worker が互いに依存します。ただし描画の可否は相手に依存しません。どのページも相手の応答なしで描画でき、cron の各処理は問い合わせられなかった分を飛ばします。どちらを先にデプロイしてもかまいません。
- `RegistryLibrary.fetch` が返すのは表のファイルだけです。パスの判定に誤りがあっても、訪問者が通るのと同じ公開ルートを実行するだけなので、非公開のデータは漏れません。
- NONSTOP コースには、配置ごとに別の fingerprint があります。Registry が保存するのは本来の配置の fingerprint だけなので、LR2 配置の Scoreboard コースページからは Registry のコースが見つかりません。
- Registry の楽曲ページに表示するプレイ人数は、Scoreboard の既定のルールである LR2 のものです。ほかのルールでの数字は Scoreboard で確かめてもらいます。
- Scoreboard が取り込むのは、公開が古い順に 500 件まで（`MAX_FOLLOWED_TABLES`）で、古くなった表を 1 時間に 1 つ読み直すので、1 日に読み直せるのは 24 件です。表がそれより多くなったら、上限と読み直しの頻度を上げる必要があります。
- 1 時間に 20 楽曲を処理し、週に 1 回確かめ直す設定で、扱えるのは約 3,000 楽曲です。Registry がそれより大きくなったら、1 回の件数を増やすか、頻度を上げる必要があります。

## 検討した選択肢

- **バインディングの代わりに公開 HTTP API を使う**: Scoreboard の `/api/public/v0/charts/{fingerprint}` と Registry の `/v0/charts/resolve` はすでにあります。ただし公開ネットワークを経由し、プレビューでは Cloudflare Access を通る必要があり、譜面ごとに 1 リクエストが要ります。バインディングなら、1 ページ分の譜面を一度に問い合わせられます。
- **相手のデータを自分で保存する**: Registry がプレイ人数を、Scoreboard が楽曲へのリンクを保存し、裏で更新する方法です。ページは相手を待たずに済みますが、どちらにも古いデータが表示され、新しいテーブルと更新処理も必要になります。時間制限つきの呼び出しなら、データは新しく保たれ、待ち時間にも上限があります。
- **両方が呼び出す第 3 の Worker を置く**: 循環はなくなりますが、それぞれの Worker が自分の D1 から答えられる問い合わせのために、デプロイ対象が 1 つ増えます。
