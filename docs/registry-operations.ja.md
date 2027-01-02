[English version](./registry-operations.md)

# Registry の運用

Be-Music Registry（`packages/app-registry`）のデプロイ、ロールバック、日々の運用と、問題が起きたときの対応をまとめます。手順が従う規則は [Registry 仕様](./registry-spec.ja.md)の §9 と §10 に、全サービス共通のデプロイ構成は[サービスと環境](./services.ja.md)の §6 にあります。

特に断りがなければ、コマンドは `.env.cloudflare` を用意したうえでリポジトリのルートで実行します。アカウントに触れるコマンドはすべて `cf` を使い、パッケージの中で実行して、その `cloudflare.config.ts` でアカウントを固定します。Wrangler は使いません。_（未検証）_ と書いたコマンドは各ツールのドキュメントに沿っていますが、Be-Music のアカウントではまだ実行していません。先にプレビューで確かめてください。

## 1. 初回デプロイの前に

環境ごとに一度だけ行います。プレビューから始めます。公式インスタンスでは、プレビューと本番の両方が動いています。本番は 2026-12-29 に `registry.be-music.app` で公開し、公開ファイルは `usercontent.be-music.app` から配信しています。以下の手順は、新しい環境を作るときのために残しています。

1. D1 データベースと R2 バケットを作り、シークレットを設定します（パッケージ README の「準備」）。Worker ごとに `SESSION_SECRET` と `MODERATOR_SUBS` が必要です。Push を使うには `VAPID_KEY` も設定します（[サービスと環境 §8](./services.ja.md#8-通知)）。
2. `registry-staging*` と `registry-artifacts*` の `r2.dev` と公開カスタムドメインを無効にします。読むのは Worker だけです（仕様 §9.1）。
3. マイグレーションを適用します: `pnpm --filter @be-music/app-registry run db:migrate:preview`。
4. 先に Dashboard をデプロイします。Registry は Dashboard の Accounts をバインドし、Dashboard は `registry` の OIDC クライアントを登録するためです。次に Registry をデプロイします: `pnpm --filter @be-music/app-registry run deploy:preview`。Worker の最初のデプロイではシークレットも渡します。`--secrets-file <file>` を付け、終わったらファイルを消します。レートリミッターの namespace（プレビューは `2101`〜`2106`、本番は `1101`〜`1106`）がアカウント内で未使用である必要があります。
5. Scoreboard は Registry の後にデプロイします。Scoreboard は Registry の `RegistryLibrary` を、Registry は Scoreboard の `ScoreboardCharts` をバインドします。まだデプロイしていないエントリーポイントへのバインディングを Cloudflare が拒む場合は、Registry、Scoreboard、もう一度 Registry の順にデプロイします _（未検証）_。
6. スモークチェック（§2.3）を行います。
7. 以後は Deploy ワークフロー（`.github/workflows/deploy.yml`）が、`devel` と `main` への push のたびに Registry のマイグレーションとデプロイを行います。順序は Dashboard の後、Scoreboard の前です。シークレット `REGISTRY_D1_PREVIEW_ID` と `REGISTRY_D1_PRODUCTION_ID`、公開ファイル用のホストを分けるなら変数 `USER_CONTENT_DOMAIN` を設定し、API トークンには Workers R2 Storage と Workers Containers の編集権限も付けます。Workflows に専用の権限はなく、Workers スクリプトの編集権限でデプロイします。ある環境に届く最初の push の前に、その環境で手順 1〜6 を済ませます。データベースがないとワークフローは失敗し、Scoreboard のデプロイには Registry の Worker が必要です。

## 2. デプロイ

### 2.1 順序

```mermaid
flowchart LR
  pr["devel への PR"] --> migrate["プレビュー D1 を移行"]
  migrate --> deploy["registry-preview をデプロイ"]
  deploy --> smoke["スモークチェック"]
  smoke --> main["devel → main"]
  main --> migrateProd["本番 D1 を移行"]
  migrateProd --> deployProd["registry をデプロイ"]
  deployProd --> smokeProd["スモークチェック"]
```

- **マイグレーションはデプロイの前に実行し、ロールバックできません。** どのマイグレーションも、動いているコードのままで成り立つようにします。Scoreboard と同じく、追加してから、コードを切り替え、最後に削除します（expand → switch → contract、[scoreboard.ja.md](./scoreboard.ja.md) §2.1）。動いているコードが使うものを消すマイグレーションは、CI がエラーにします（[versioning.ja.md](./versioning.ja.md#6-サービス) §6）。
- **Container イメージの変更**（`container/Dockerfile`）: FFmpeg を変えたときは `src/convert/recipes.ts` の `FFMPEG_TOOLCHAIN` が変わります。Node や、bundle したコマンドの依存パッケージを変えたときは、`SOUND_FONT_TOOLCHAIN` か `PREVIEW_TOOLCHAIN` が変わります。ベースイメージのダイジェストを変えただけなら、どれも変わりません。本番の前にプレビューへデプロイし、フィクスチャを変換してください。古いツールチェーンの変換結果は有効なままで使い回され、それで準備したドラフトのマニフェストも変わりません。新しいイメージの出力に置き換える必要があるときは、レシピに新しい ID を付けてください（[バージョンとマイグレーション](./versioning.ja.md#6-サービス)）。`recipes.test.ts` は、ツールチェーンの名前を Dockerfile が入れるものに合わせ、レシピの新しいダイジェストを記録するまで失敗します。Durable Object スケジューリングポリシー（§2.4）では、実行中の Container が入れ替わるのは、これらのツールチェーンのどれかが変わったときだけです。イメージのそれ以外の変更は、Container が停止し、次に起動したときに反映されます。Container は、仕事のない状態が 5 分（動画用は 20 分）続くと停止します。
- **リプレイやフィンガープリントの意味を変える変更**は [ADR 0019](./adr/0019-source-qualified-option-values.ja.md) に従います。公開済みのマニフェストは書き換えません。新しいフィンガープリントをデプロイしたら、保存済みのものを計算し直します（§5.3）。

### 2.2 本番デプロイの前に

- 同じコミットのプレビューデプロイがスモークチェックを通っている。
- 途中で止めたくない長い変換ジョブが動いていない。受け付けの状態は管理ページに、動いているジョブの数は `select count(*) from jobs where state = 'running'` でわかります。試験では、デプロイしても実行中の Workflow は止まりませんでした。ジョブも開始時のコードのまま最後まで動くはずなので、デプロイ後も数分は古いコードが動くことがあります（仕様 §5.4）。デプロイで実行中の Container が入れ替わり、変換が途中で止まるのは、ツールチェーンを変えたときだけです。ただし、本番を切り替えるデプロイ（§2.4 の手順 3）では、古い Container も入れ替わる可能性があります。止まったジョブは再実行され（§6.1）、prepare は残りのファイルだけを変換します。

### 2.3 スモークチェック

デプロイした環境に対して実行します（`$REGISTRY` はその origin、`$FILES` はその `USER_CONTENT_ORIGIN`）。プレビューの Registry で Cloudflare Access を通さずに開けるのは `/v0/*`、`/preview/*`、`/bemuse/*`、`/tables/*` だけなので（[services.ja.md](./services.ja.md) §2.1）、`/` は Access にサインインしたブラウザーで確認します。

| 確認                                                   | 期待する結果                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| `curl -sI $REGISTRY/`                                  | 200、`content-security-policy` がある                                    |
| `curl -s $REGISTRY/v0/tracks?q=test`                   | 200 の JSON                                                              |
| `curl -s $REGISTRY/bemuse/index.json`                  | `songs` を含む 200 の JSON、CORS は `*`                                  |
| `curl -sI $FILES/releases/<release id>/files/<sha256>` | 公開済みファイルなら 200、`x-content-type-options: nosniff`、Cookie なし |
| `$REGISTRY` にサインインし、ドラフトのページを開く     | アーティストとドラフトの一覧                                             |
| モデレーターで管理ページを開く                         | 報告の一覧と、「アップロードの受け付け」の「受け付け中」                 |
| フィクスチャをアップロード → スキャン → 準備 → 試聴    | READY になり、プレビューが再生できる                                     |

受け付けを停止している間（§4）は、管理ページには停止中であることとその理由が表示され、フィクスチャはアップロードできません。

### 2.4 Container を Durable Object スケジューリングポリシーへ移す

`registry-converter` と `registry-video-converter` は、Cloudflare の既定の[スケジューリングポリシー](https://developers.cloudflare.com/containers/configuration/scheduling-policy/)で作りました。Cloudflare はこのポリシーを非推奨にしましたが、終了日は示していません。application のポリシーは後から変えられないので、新しい application を 2 つ作って置き換えます。Durable Object のクラスも別に用意します。

| 既定のポリシー                                        | Durable Object ポリシー                                   |
| ----------------------------------------------------- | --------------------------------------------------------- |
| `registry-converter`, `ConverterContainer`            | `registry-converter-object`, `ConverterObject`            |
| `registry-video-converter`, `VideoConverterContainer` | `registry-video-converter-object`, `VideoConverterObject` |

プレビューの application は、名前の末尾に `-preview` が付きます。古い設定に `schedulingPolicy` を追加しないでください。新しい Worker が公開された後で、デプロイが失敗します。

1. **新旧を並べる。** どの環境にも 4 つの application があります。どちらの組で変換するかは、`cloudflare.config.ts` の `objectScheduling` で選びます。選ばなかった組は変換に使いません。
2. **プレビューで確かめる。** WAV の音声、BMP の画像、MPEG の動画があり `#PREVIEW` のないドラフトと、SoundFont を使うドラフトを準備します。どちらも READY になり、再生できることを確かめます。そのあともう一度デプロイし、別のドラフトを準備します。2026-12-29 に、これらをすべて含むドラフト 1 つが 20 秒で READY になり、音声・画像・動画とも再生できました。デプロイ前から動いている Container での新しい変換は、まだ確かめていません。
3. **本番を切り替える**（現在）。`objectScheduling` は、どの環境でも `true` です。手順 1 はまだ本番に入っていなかったので、本番の次のデプロイでは、新しい application の作成と切り替えが同時に行われます。プレビューでも同時に行いました。受け付けを停止していて（§4）、動いているジョブがないときにデプロイしてください。動いているジョブがあると、Workflow が開始時のバージョンのまま動くので（仕様 §5.4）、古い Container を使い続けます。その Container は同じデプロイで入れ替わる可能性があり、その場合、ジョブは再実行されます（§6.1）。デプロイしたら、手順 2 と同じように本番でドラフトを準備し、新しい application で変換したことを確かめます。

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications instances list --application-id <application-id>
   ```

4. **古いものを削除する。** 数日のあいだ使われていないことを確かめてから、古いクラスをコードから、その application を `containers` から削除し、`exports` の項目を [`deleted` の tombstone](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) に置き換えます。クラスは何も保存していないので、失われるデータはありません。デプロイしても application はアカウントに残るので、ID を指定して削除します _（未検証）_。

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications list
   ```

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications delete <application-id>
   ```

**切り替えを戻すとき**は、`objectScheduling` を変えてデプロイします。本番だけを戻すなら `preview || dev`、すべての環境を戻すなら `false` にします。戻せるのは手順 4 の前までです。終わった変換は、どちらの Container で行っても、レシピと元ファイルをキーに R2 に残ります。再実行したジョブは残りだけを変換します。新しいクラスは `exports` に残してください。tombstone なしでクラスを消したデプロイは拒否されます。

## 3. ロールバック

戻すのは Worker で、データは戻しません。

1. バージョンを一覧し、最後に正常だったものへ戻します _（未検証）_。Durable Object のクラスを作成または削除したデプロイ（§2.4 の手順 1 と 4 など）より前のバージョンには、Cloudflare の制限で[戻せません](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)。その場合は、クラスを残したまま、問題の変更をリポジトリで取り消してデプロイします。

   ```bash
   pnpm --filter @be-music/app-registry exec cf workers versions list --worker registry
   ```

   ```bash
   pnpm --filter @be-music/app-registry exec cf workers deployments create --worker registry --strategy percentage --versions '[{"version_id":"<version-id>","percentage":100}]'
   ```

2. マイグレーションは適用されたままです。前のコードは新しいスキーマで動く必要があり、expand → switch → contract の規則がそれを保証します。マイグレーション自体が誤っていたときは、それを直す新しいマイグレーションを書きます。
3. D1 を過去の時点に戻すのは最後の手段です。その時点より後の書き込みは、公開や取り下げも含めてすべて失われます。先に受け付けを停止し（§4）、失ったものを記録してください。データベース ID は `REGISTRY_D1_PRODUCTION_ID`（プレビューは `REGISTRY_D1_PREVIEW_ID`）です _（未検証）_。

   ```bash
   pnpm --filter @be-music/app-registry exec cf d1 time-travel restore <database-id> --timestamp <RFC 3339 time>
   ```

4. R2 のオブジェクトは戻しません。Blob は内容でアドレスされ、参照がある限り残ります。ガベージコレクションが消すのは、猶予期間を過ぎても参照する行がないものだけです。

## 4. 受け付けの停止

停止すると、新しいアップロード、スキャン、準備、ジョブの再試行を断り、待機中のジョブも始めません。動いているジョブは最後まで進み、閲覧、公開、取り下げはそのまま使えます。コストや変換 Container の様子がおかしいときは、まず停止してから調べます。

- **管理ページ**: アカウントメニューの「運営」（`/admin`）→「アップロードの受け付け」→「受け付けを停止する…」→ 理由を入力（受け付けを断るときに作者に表示されます）→「停止する」。「受け付けを再開する…」で戻します。
- **API**: モデレーターとして `PUT /v0/admin/intake` に `{"paused": true, "reason": "…"}` を送ります。

どちらも監査ログに残り（`intake.pause`、`intake.resume`）、デプロイなしですぐに効きます。

本番は、受け付けを停止した状態で公開しました。再開するのは、利用規約とプライバシーポリシーの確認が済んでからにします（仕様 §10.1）。

## 5. 制限

| 制限                                 | 値                                                              | 場所                                                                             |
| ------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| アップロードセッション               | Account ごとに毎分 300                                          | `cloudflare.config.ts` の `UPLOAD_LIMITER`                                       |
| 公開（すべての種類）                 | Account ごとに毎分 10                                           | `PUBLISH_LIMITER`                                                                |
| 報告                                 | Account またはアドレスごとに毎分 5                              | `REPORT_LIMITER`                                                                 |
| 検索と譜面の解決                     | Account またはアドレスごとに毎分 120                            | `SEARCH_LIMITER`                                                                 |
| 新しいドラフト                       | Account ごとに毎分 30                                           | `DRAFT_LIMITER`                                                                  |
| 新しいドラフト                       | Account ごとに 1 日 100、または個別の上限（§5.4）               | `src/drafts/quotas.ts` の `DRAFT_QUOTA`                                          |
| ジョブの再試行                       | Account ごとに毎分 10                                           | `RETRY_LIMITER`                                                                  |
| 同時に進める準備                     | 全体で 4、Publisher ごとに 2（再試行を含む）                    | `cloudflare.config.ts` の `PREPARES_IN_TOTAL`、`PREPARES_PER_PUBLISHER`          |
| ドラフトのファイル数、サイズ、譜面数 | 仕様 §9.3                                                       | `UPLOAD_LIMITS`、`src/scan/analyze.ts`                                           |
| 終わっていないアップロード           | 開始から 24 時間で中止                                          | `abortExpiredUploads`（毎時）                                                    |
| ステージングのファイル               | 公開か取り下げの後か、作者が 7 日放置すると削除（仕様 §9.3）    | `discardStaleStaging`（毎時）                                                    |
| 冪等キー                             | リクエストから 24 時間で削除                                    | `purgeExpiredIdempotencyKeys`（毎時）                                            |
| トップページの登録数                 | 5 分より古ければ、表示した後に数え直し                          | `src/browse/counts.ts` の `COUNTS_MAX_AGE_MS`（毎時にも実行）                    |
| クエリプランナーの統計情報           | 表の行数が約 10 倍に増えたら取り直し                            | `refreshStatistics`（毎時）                                                      |
| 変換 Container                       | 16 インスタンス。動画、SoundFont、プレビュー用は 2 インスタンス | `src/convert/converter.ts` の `CONVERTER_INSTANCES`、`VIDEO_CONVERTER_INSTANCES` |

Cloudflare はレート制限を拠点ごとに数えるので、制限はおおよその値です。429 は `rate-limited` を、断られた準備や再試行は `too-many-jobs` を、1 日の上限を超えたドラフトは `draft-quota` を返します。上限は、直近 24 時間に Account が始めたドラフトの数で数えます。削除したドラフトも含みます。レート制限や Container 数の変更にはデプロイが必要です。

送信済みの登録が準備の枠を待っているときは、枠が空きしだい始まります。準備が終わると、Registry は空いた枠を Publisher に順に割り当てます。各 Publisher のいちばん古い登録から、準備中の件数が少ない Publisher を先にするので、一人の一括登録がほかの Publisher を待たせません。Cron も毎分同じことをします。

### 5.1 回収候補の集計

モデレーターとしてサインインし、Registry の `/v0/admin/gc/report` を開く。手動実行のたびにマニフェストと ZIP 目録を読み、`archives/` を 1 回、`blobs/` を 2 回一覧取得する。通常の定期清掃は起動しない。

応答の `dryRun` は常に `true`。`blobs` と `archives` のそれぞれで、次の分類ごとに件数（`objects`）と R2 に保存した本体のバイト数（`bytes`）を返す。参照だけのオブジェクトは 0 バイトとして数える。

| 分類         | 意味                                             |
| ------------ | ------------------------------------------------ |
| `referenced` | リリースや下書きから直接または間接的に使用中     |
| `recent`     | 参照がなく、R2 への書き込みから 7 日以内         |
| `candidates` | 参照がなく、R2 への書き込みから 7 日を超えたもの |
| `unknown`    | キーが既知の形式に合わず、判定の対象外           |

`startedAt` と `cutoff` は Unix 時間のミリ秒。基準はオブジェクトの保存時刻で、参照が外れた時刻は分からない。集計値を削除の根拠にしない。

`409 invalid-state` では、まず別のバージョンの manifest か ZIP 目録が残っていないか調べる。集計はそれを読めず、書き直すまで停止する。残っていなければ、実行中のジョブの終了を待ち、更新が少ない時間に再実行する。`409 artifact-missing` は参照元と保存先の欠損を調べる。保持するハッシュが 10 万件を超える場合は `503` で停止する。失敗時に途中までの件数は返さない。

### 5.2 既存データの移行

モデレーターとして対象環境の Registry にサインインし、ブラウザのコンソールで次の照合を実行する。既定では読み取りだけを行う。毎回 §5.1 と同じ全体集計を行い、1 回につき ZIP 1 件または個別ファイル最大 500 件を検証する。R2 の読み取り回数が多いため、並列実行は避ける。

```js
async function migrateStorage(kind, apply = false, after) {
  let objects = 0;
  let bytesSaved = 0;
  do {
    const response = await fetch('/v0/admin/storage/migrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, apply, after }),
    });
    if (!response.ok) throw new Error(await response.text());
    const page = await response.json();
    objects += page.objects;
    bytesSaved += page.bytesSaved;
    after = page.next;
    console.log({ kind, objects, bytesSaved, after });
  } while (after);
}
await migrateStorage('archives');
await migrateStorage('files');
```

`objects` は照合した件数、`bytesSaved` は新たな目録のサイズを差し引いた R2 本体の削減バイト数。照合時は見込み値になる。ほかのファイルとして使用中の ZIP と、バンドル自体は置き換えない。

1. §5.1 の値を記録し、実行中のジョブが終わってから受付を停止する（§4）。作業中は公開、ほかの移行、R2 の直接操作を避ける。
2. 適用すると、目録の保存と再確認後に旧 ZIP 本体を削除し、個別ファイルは検証した ETag が一致するときだけ範囲参照で上書きする。実行する場合は `await migrateStorage('archives', true)`、続いて `await migrateStorage('files', true)` を実行する。
3. エラー時は原因を確認し、直前に成功したページの `after` を第 3 引数に渡して再開する。途中で適用した変更は残る。先頭から再実行しても移行済みの項目は対象外になる。
4. 両方の照合を再実行し、§5.1 の集計、代表的な ZIP の SHA-256 と範囲取得を確認してから受付を再開する。

### 5.3 フィンガープリントの再計算

譜面フィンガープリントの対象になる内容を変えてデプロイしても、保存済みの値は、モデレーターが計算し直すまで古いまま残る。それまでは、新しいフィンガープリントで検索しても譜面が見つからない。直近の変更は、bmson の譜面に対するもの（[ADR 0077](./adr/0077-bmson-judge-rank-in-fingerprints.ja.md)）。

モデレーターとして対象環境の Registry にサインインし、ブラウザのコンソールで次の照合を実行する。1 回のリクエストで、リリース 1 件の譜面ファイル、または最大 50 件のコースのステージを読む。`format` を指定すると、その形式の譜面だけを対象にする。すべての形式に関わる変更のときは指定しない。

```js
async function recomputeFingerprints(kind, { format, apply = false, after } = {}) {
  let changed = 0;
  do {
    const response = await fetch('/v0/admin/fingerprints/recompute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, format, apply, after }),
    });
    if (!response.ok) throw new Error(await response.text());
    const page = await response.json();
    changed += page.changed.length;
    for (const problem of page.problems ?? []) console.warn(page.releaseId, problem);
    for (const course of page.unresolved ?? []) console.warn(course);
    after = page.next;
    console.log({ kind, changed, after });
  } while (after);
}
await recomputeFingerprints('releases', { format: 'bmson' });
await recomputeFingerprints('courses');
```

1. 先にリリースへ適用する: `await recomputeFingerprints('releases', { format: 'bmson', apply: true })`。譜面の行とカタログを更新し、新しいフィンガープリントを入れたマニフェストの写しを保存する。公開時のマニフェストは、元の URL でそのまま残る（仕様 §4.6）。
2. 次にコースへ適用する: `await recomputeFingerprints('courses', { apply: true })`。ステージのフィンガープリントはリリースから取るので、手順 1 より前に照合しても変更は見つからない。最新の revision は番号を保ったまま course fingerprint が変わり、そのランキングは空から始まる。
3. コンソールの警告を調べる。`problem` は、譜面ファイルがないか読めないこと、またはマニフェストが別のバージョンであることを示す。その部分は古いフィンガープリントのまま残る。`unresolved` は、譜面ファイルを特定し直す必要があるステージの番号（1 から数える）を示す。そのコースは変更しない。
4. 両方の照合を再実行し、変更が 0 件になることを確認する。

コースと難易度表のためだけに特定した譜面は、ファイルを Registry に残していないので、計算し直せない。変更と一緒に入るマイグレーションが、そうした譜面に古いという印を付ける。誰かがコースか難易度表の編集ページで同じファイルを選び直すまで、検索では見つからない。選び直したら、手順 2 をもう一度実行する。

受付は止めなくてよい。ページごとに完結するので途中で止めてもよく、再実行すると適用済みの項目は対象外になる。デプロイより前に解析したドラフトは、公開しても古いフィンガープリントのままになる。そうしたドラフトが公開されたあとで、同じ手順をもう一度実行する。

### 5.4 Account ごとに 1 日の上限を変える

複数のアーティストの代理人など、一度に多くの楽曲を登録する人には、1 日の上限を個別に設定するか、無制限にできます。次のドラフトから効き、デプロイは要りません。

- **管理ページ**: アカウントメニューの「運営」（`/admin`）→「登録件数の上限」→「ユーザーの上限を設定する…」→ ユーザーを選び、件数か「無制限」を指定します。一覧にあるユーザーは「変更する…」から、上限の変更や標準への復帰ができます。
- **API**: モデレーターとして `PUT /v0/admin/draft-quotas/:accountSub` に `{"limit": 500}` を送ります。無制限は `{"limit": null}` です。`DELETE` で標準に戻ります。`GET /v0/admin/draft-quotas` は、個別の上限がある Account と、それぞれが直近 24 時間に始めたドラフトの数を返します。

上限は `draft_quotas` テーブルにあり、行がない Account には `DRAFT_QUOTA` を使います。変更は監査ログに残ります（`draft-quota.set`、`draft-quota.reset`）。無制限の Account にも、毎分 30 件の新しいドラフトなど、上の表のほかの制限は効きます。

## 6. インシデント

どのインシデントも、始まった時刻、利用者に見えていること、自分が変えたことを書き留めるところから始めます。シークレット、署名付き URL、個人データ、原本の中身はログに残しません（仕様 §10）。

### 6.1 コストが上がる、変換が止まらない

1. 受け付けを停止します（§4）。
2. ジョブを確認します: `select kind, state, count(*) from jobs group by 1, 2`。Container と Workflow は Workers のアナリティクスで確認します。
3. 失敗し続けるジョブは `MAX_JOB_ATTEMPTS`（3）回で止まります。デプロイや D1 の過負荷、Container 不足などの一時的な失敗では、止まらずに最長でおよそ 1 日先送りします: `select id, kind, deferrals, retry_at from jobs where retry_at is not null`。リース（ハートビートなしで 10 分）を過ぎたジョブは次のスイープで再び取得されます。一つのドラフトが繰り返すときは、作者としてドラフトのページからジョブを取り消すか、D1 で `cancelled` にして理由を残します。
4. 原因を直してデプロイしたら、受け付けを再開します。

### 6.2 リリースをすぐに取り下げる

報告を受け付けただけでは、リリースの配信は止まりません。モデレーターが判断するまで公開されたままなので、新しい報告は早めに確認してください。モデレーターは管理ページの報告から、確認が終わるまでリリースを保留にするか、取り下げます。報告のないリリースは、理由を添えて `POST /v0/admin/releases/:id/takedown` を呼びます。報告の「**Studio を開く**」から、下書きや非公開のものを含む Publisher のほかの作品と、各リリースの ID を確認できます。Registry はリリースの配信をすぐに止め（クライアントは取得済みの応答を最大 60 秒使い回すことがあります）、アウトボックスがカタログから外します。クライアントがすでにダウンロードしたコピーは回収できません（仕様 §10.1）。

リリースを保留にしている間、その配布には新しいリビジョンを公開できず、同じ譜面ファイルは誰も公開できません（仕様 §10.1）。保留のまま放置しないでください。報告を却下すると保留は解けます。ただし、ほかの未対応の報告でも保留にしているときは、保留が続きます。判断を待っている登録は、報告を却下すると 1 分以内に、受け付けを停止しているときは再開後に公開されます。取り下げたあとは、同じファイルをもう一度登録できます。再公開の審査は未実装なので、出し直されていないかを見て、あれば新しいリリースも取り下げてください。

保留になるのは、対象のリリースだけです。同じ譜面ファイルをすでに含んでいる、同じ配布の別のリビジョンやほかの Publisher のリリースは、公開されたままです。次の SQL で一覧し、侵害しているものは同じように取り下げます:

```sql
select distinct r.id, r.distribution_id, r.revision, r.visibility
from releases held
  join release_charts hc on hc.release_id = held.id
  join chart_revisions hcr on hcr.id = hc.chart_revision_id
  join chart_revisions cr on cr.sha256 = hcr.sha256
  join release_charts rc on rc.chart_revision_id = cr.id
  join releases r on r.id = rc.release_id
where held.id = '<リリース ID>' and r.id <> held.id and r.state = 'published';
```

数分たってもカタログに残っているときは、アウトボックスを確認します: `select id, event_type, attempts, status from outbox where status != 'done' order by created_at`。8 回試して `failed` になったイベントはオペレーターを待っています。原因を直してから、`attempts = 0` で `pending` に戻してください。

### 6.3 マルウェア、ドメインの警告

1. リリースを取り下げ（§6.2）、続けてアップロードされそうなら受け付けを停止します。
2. 該当するホスト（`usercontent.be-music.app` か Registry のホスト）を Google Search Console（または警告を出したサービス）で確認します。
3. 有害なものを配信しなくなってから、再審査を依頼します。

### 6.4 シークレットが漏れた

- **`SESSION_SECRET`**: `cf workers secrets update SESSION_SECRET --worker registry --type secret_text --text "$(openssl rand -base64 32)"` で新しい値を設定します _（未検証）_。値はシェルがその場で作るので、画面にもシェルの履歴にも残りません。Registry のセッションはすべて切れ、作者はサインインし直します。この値で署名したプレビューのリンクも使えなくなります。
- **`VAPID_KEY`**: 新しい鍵を作って設定します（[サービスと環境 §8](./services.ja.md#8-通知)）。Push の購読はすべて無効になり、利用者は Push を有効にし直します。
- **OIDC や Accounts のシークレット**: Dashboard の手順に従います。Registry 側の変更は要りません。
- **モデレーターのアカウント**: その `sub` を `MODERATOR_SUBS` から外し、`audit_events` で何をしたかを確認します。

### 6.5 Registry が落ちている

プレイヤーは読み込んだリリースを保持し、読めないカタログは飛ばします。Dashboard は数字なしで Registry のカードを表示します（[ADR 0047](./adr/0047-dashboard-reads-registry-summary.ja.md)）。`registry` Worker の Issues（[services.ja.md の 7 章](./services.ja.md#7-監視)）と D1 の状態を確認し、デプロイが原因ならロールバックして（§3）、サービスの状況チャンネルで経緯を伝えます。

## 7. 未計測のもの

本番の準備（仕様 §12 のステップ 7）には、リポジトリだけではできない作業も必要です。誰でもアップロードできるようにする前に、ライセンスのあるフィクスチャを使ってプレビューで行い、結果をここに記録してください。

| 作業                                                                        | 状態   |
| --------------------------------------------------------------------------- | ------ |
| 負荷: 想定ピーク時のアップロード、カタログ、配信                            | 未実施 |
| コスト: リリースあたりの Container 時間と R2 容量、アカウントの予算アラート | 未実施 |
| 実際の最大級のパッケージに対する Container のディスクとインスタンスタイプ   | 未実施 |
| ブラウザー間: Chrome、Firefox、Safari でのアップロード、試聴、プレイ        | 未実施 |
| E2E: 実際の Bemuse でのカタログとリリースのプレイ（AC-09、AC-27、AC-35）    | 未実施 |
| 原本アーカイブのマルウェアスキャン（仕様 §10、SHOULD）                      | 未実施 |
