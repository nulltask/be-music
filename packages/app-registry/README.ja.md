[English version](./README.md)

# @be-music/app-registry

Be-Music Registry の Worker を Cloudflare Workers 上で動かす Hono アプリです。データは D1 に保存し、今後 R2 も使います。[実装仕様](../../docs/registry-spec.ja.md)

## 実装済みのもの

Registry HTTP API v1 のうち publisher の部分です（仕様の §3.4 と §7）。

- `GET` / `PATCH /v1/me/artist`: アカウントごとに 1 つの Artist。最初に使うときに作ります。slug と表示名は Accounts の公開プロフィールに従い、Registry は自己紹介とリンクだけを保存します。
- `GET /v1/me/publishers`: そのアカウントが公開に使える Publisher（自分の Artist と、所属する Organization とそのロール）。
- `GET /v1/artists`、`GET /v1/organizations`（`?q=&cursor=&limit=`）と `GET /v1/artists/:id`、`GET /v1/organizations/:id`。
- `POST /v1/organizations` と `PATCH /v1/organizations/:id`: チームの作成と、名前や slug の変更。
- `GET /v1/organizations/:id/members`、`PATCH` / `DELETE /v1/organizations/:id/members/:accountId`: メンバーの一覧、ロールの変更、脱退と除名。最後の owner は脱退も降格もできません。
- `GET` / `POST /v1/organizations/:id/invitations` と `POST /v1/invitations/:id/accept`: Artist を指定して 1 つのアカウントを招待します。招待は 7 日で期限が切れます。

更新には、ゲストではないアカウントでのサインインが必要です。この API 向けの Accounts アクセストークンか、`Origin` が完全に一致する Registry のホスト専用セッションを使います。作成の POST には `Idempotency-Key` が必要です。エラーは `application/problem+json` で返します。更新はすべて監査イベントに記録します。

draft とアップロードです（仕様の §5.1 と §8）。

- `POST /v1/drafts`、`GET` / `PATCH /v1/drafts/:id`: そのアカウントが作者として使える Publisher（自分の Artist、または任意のロールで所属する Organization）の下の draft。曲の名前と権利を設定します。`PATCH` には draft の ETag（generation）を `If-Match` で送る必要があり、generation を 1 つ進めます。
- `POST /v1/drafts/:id/uploads`、`GET /v1/drafts/:id/uploads`、`GET /v1/uploads/:id`: ファイルのパスごとに 1 つの R2 multipart upload。R2 のキーはサーバーが決めます。同じパスで送り直したファイルは前のファイルを置き換えます。大文字小文字や正規化だけが違うパスは拒否します。draft に入るのは最大 10,000 ファイル、合計 2 GiB で、1 ファイルは最大 512 MiB です。
- `PUT /v1/uploads/:id/parts/:number`、`POST /v1/uploads/:id/complete`、`DELETE /v1/uploads/:id`: part はちょうど 16 MiB（最後だけ短い）で、順不同で送れ、失われたら送り直せます。アップロードは受け取った part の一覧を返すので、中断したアップロードは残りだけを送ります。期限は 24 時間です。完了時には、すべての part と保存されたサイズを確かめます。
- `POST /v1/drafts/:id/inventory/commit`（`If-Match` 付き）は、その generation のファイルを確定して scan ジョブを登録します。`GET /v1/jobs/:id` でジョブを確認できます。

- `POST` / `GET /v1/drafts/:id/rights-declarations`: アップロードした人の権利宣言（仕様の §10.1）。立場（作者、権利者から許諾を得た配布者、差分譜面の作者）と、許可する用途それぞれ、差分なら本体パッケージの URL を受け取ります。Registry は規約のバージョン、アカウント、Publisher、日時を記録します。今の規約（`TERMS_VERSION`）と違うバージョンでの宣言は拒否します。draft は最新の宣言と、権利設定で有効にしたのに宣言されていない用途を返します。

draft の状態と generation は仕様の §8 に従います。その Publisher で作者として操作できないアカウントには、draft、アップロード、ジョブのいずれも 404 を返します。

scan です（仕様の §5.2）。

- inventory の確定は、応答を返した直後に scan を始めます。1 分ごとの Cron Trigger が、待ちの scan と、Worker が途中で止まった scan（lease は 10 分）を拾います。3 回失敗した scan は失敗として終えます。
- scan はすべてのファイルを staging から読み、SHA-256 をサーバーで計算します。各譜面を `@be-music/chart-parser` で解析し、MD5、譜面 fingerprint、エンコーディング、モード、特徴を求めます。譜面の音声、BGA、画像は、プレイヤーと同じ `@be-music/chart-model` の規則で解決します（`src/scan/analyze.ts`）。
- レポートは staging に保存し、`GET /v1/drafts/:id/scan-report` が draft の今の generation のレポートを返します。エラーがある draft は NEEDS_FIX に、それ以外は SCANNED に進みます。draft がすでに別の generation に進んでいれば、その scan は適用せずにキャンセルします。
- `POST /v1/jobs/:id/cancel` と `/retry` で scan を止めたり、やり直したりできます。

作者向けのページです（仕様の §3.1）。共通のサービステーマを使い、サーバーで描画します。

- `/` は、そのアカウントが作者として操作できる draft の一覧です。名義にする Publisher を選んで新しい draft を作れます（同じ一覧を `GET /v1/drafts` でも返します）。
- `/drafts/:id` は draft 1 件のページです。アップロード、scan の状態と結果（譜面、モード、BPM、エンコーディング、MD5、問題）、情報、権利を表示します。scan の実行中は 5 秒ごとに再読み込みします。
- スクリプトはアップロードだけです（`client/`。`build:client` が `src/pages/client.generated.ts` にまとめます）。ファイル、フォルダー、ドロップを受け付け、ZIP はページの中で開きます。各ファイルを part に分けて再試行しながら送り、一時停止もできます。Registry がすでに持っている分から再開するので、再読み込みしたあとに同じファイルを選び直せば、足りない part だけを送ります。
- フォームはページと同じパスに送り、API と同じ処理と同じ Origin の確認を通ります。権利のフォームは、宣言した用途そのものを draft の権利設定にします。

scan は今のところ Worker の中で動きます。LRX の譜面はまだ scan せず、512 MiB を超える ZIP は先に展開する必要があります。Container と Workflows での変換、譜面の試遊、release は、実装順序（仕様の §12）の次の段階で追加します。

## 準備

D1 のデータベース（`cf d1 create registry`、`cf d1 create registry-preview`）を作り、ID を `REGISTRY_D1_PRODUCTION_ID` と `REGISTRY_D1_PREVIEW_ID`（`.env.cloudflare`）に入れます。R2 のバケット `registry-staging`、`registry-artifacts` と、それぞれの `-preview` を作り、`SESSION_SECRET` を `cf secret put` で設定します。`registry` の OIDC クライアントは、Dashboard が `SERVICE_NAMES`（`scripts/cloudflare/env.ts`）から登録します。

## データベース

`pnpm db:generate` は `src/db/schema.ts` からマイグレーションを書き出します。`pnpm db:migrate:local`、`db:migrate:preview`、`db:migrate:production` で適用します。

## テスト

`pnpm test --project @be-music/app-registry` は、workerd の D1（Miniflare）と偽の Accounts を使って API をテストします。
