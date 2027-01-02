[English version](./README.md)

# @be-music/app-scoreboard

Be-Music Scoreboard の API を Cloudflare Workers 上で提供する Hono アプリです。データの保存には D1 と R2 を使います。[サービス仕様](../../docs/scoreboard.ja.md)

<details>
<summary>目次</summary>

- [実装済みのもの](#実装済みのもの)
- [準備](#準備)
  - [Secrets](#secrets)
- [データベース](#データベース)
- [デプロイ](#デプロイ)
- [ページ](#ページ)
  - [アイコン](#アイコン)
- [テスト](#テスト)

</details>

## 実装済みのもの

- 独立した Accounts に OIDC でログイン。ゲスト、パスキー、設定済みの Discord／Google に対応。
- `POST /api/v0/scores`: リプレイ（gzip）を送信します。サーバーは対象かどうかの判定と、play / chart fingerprint の
  ドキュメントの確認（検証レイヤー L1〜L4、リプレイの譜面を play document と照合できるときは L5）を行い、`lr2`・`beatoraja`・`dx` で再計算し、
  ログを R2 に保存して自己ベストを更新します。再送された同じプレイはそれと分かり、別のアカウントからの同じプレイは
  拒否します。
- `GET /api/v0/charts/:chartFingerprint/scoreboard` と `.../scoreboard/me`: ランキング。アシスト付きのプレイ、匿名の
  プレイヤー、「このルールセットでプレイしたもの」のフィルタ付き。
- `GET /api/v0/scores/:id` と `.../replay`。
- コースのプレイ（docs/scoreboard.ja.md 6.1 節）: `POST /api/v0/course-scores`、最新のプレイ、1 プレイ、そのリプレイ、
  プレイの非表示、コース、そのランキングと自分の順位。コースとルールセットごとのベスト（トロフィーのベストを含む）を持ちます。
- `ENABLE_PUBLIC_API=true` の場合のみ `GET /api/v0/openapi.json`: OpenAPI 3.1 のドキュメント。ルートの valibot スキーマ（`src/api/schemas.ts`）から生成します。リファレンスページは `/api-reference` です。コピーを [`openapi.json`](./openapi.json) としてコミットしており、古くなるとテストが失敗します。API を変えたら `vp test run -u` で更新してください。

- `GET /api/v0/library/subscriptions`、`GET`/`PUT`/`DELETE /api/v0/library/subscriptions/:type/:id`、`GET /api/v0/library/contains?type=&id=`: サインイン中の Account の Be-Music Registry のサブスクリプションと、対象がライブラリにある理由。`REGISTRY` service binding を通じて Registry の `RegistryLibrary` エントリポイントに渡します。サインインしていなければ 401、ゲストなら 403、binding がなければ 503 を返します。
- `ScoreboardCharts` エントリポイントは、Registry の `SCOREBOARD` service binding に、確認済みの譜面ファイルに対応する譜面 fingerprint を返します。これで、Registry にない譜面を含む Registry のコースも、このランキングを共有できます。Registry の楽曲ページとドラフトページのために、公開一覧にある譜面の chartset と LR2 でのプレイ数も返します。
- 譜面ページとコースページには、Registry で公開されている楽曲やコースを表示します。1 時間ごとの Cron Trigger は、Registry が公開している難易度表も取り込みます。どちらも `REGISTRY` binding を通します（[ADR 0055](../../docs/adr/0055-registry-scoreboard-bindings.ja.md)）。

- `scoreboard.be-music.app` のルートのページ: 新着スコアとコースのプレイ（トップ）、スコア、譜面のランキング、作品、コース、
  コースのプレイ、プレイヤー。

- `GET /api/v0/me/rivals/:handle/charts` と `POST /api/v0/charts/offers`: 本人とライバルを譜面ごとに比べた一覧と、ライブラリにない譜面を Registry が配布している場所（[ライバル](../../docs/scoreboard.ja.md#9-ライバルターゲットゴースト)）。
- `GET /api/v0/me/near`: クリアか 1 つ上の順位まであと少しの譜面。
- `GET /api/v0/charts/:chartFingerprint/opponents`: 譜面のベストをゴーストにして競える相手。
- `GET /api/v0/me/overtaken`: 30 日以内にライバルに抜かれた譜面。
- `POST /api/v0/charts/summaries`: 複数の譜面の遊んだ人数とクリアした人数、自分の順位、上位のライバルの記録。

スコア共有画像はブラウザーで生成し、`PUT /api/v0/scores/:id/card` で送信して `/scores/:id/card` で配信します。

Worker はスコアの送信を次の順で検証します（`src/api/v0.ts`、`src/scores/submit.ts`）。各段階の規則は [docs/scoreboard.ja.md](../../docs/scoreboard.ja.md) の 5 章と 6 章にあります。

```mermaid
flowchart TD
  post(["POST /api/v0/scores"]) --> gate{"ログイン済み、レート制限内、<br/>正しく対象のリプレイ?"}
  gate -->|いいえ| e4xx["401 / 429 / 400 / 422"]
  gate -->|はい| dup{"submission id が<br/>保存済み?"}
  dup -->|"はい、同じプレイヤー"| r200["200: 保存済みの結果"]
  dup -->|"はい、別のアカウント"| e409["409"]
  dup -->|いいえ| docs{"ドキュメントが fingerprint<br/>やリプレイの譜面<br/>と一致（L1〜L5）?"}
  docs -->|いいえ| reject["409 / 422"]
  docs -->|はい| sim["lr2・beatoraja・dx<br/>で再計算"]
  sim --> store["R2: リプレイ<br/>D1: スコア、結果、ベスト"]
  store --> r201["201: 結果と順位"]
```

## 準備

`cf dev`、`cf build`、`cf deploy` は、`cloudflare.config.ts` が指定するエントリポイント `src/index.ts` から、
Cloudflare Vite プラグイン（`vite.config.ts`）で Worker をバンドルします。ワークスペースのパッケージは `source`
エクスポート条件でソースを直接読むので、個別のビルドは要りません。`cf dev` は Vite の開発サーバーを動かし、`src/` を
変えると Worker を読み込み直します。デプロイせずにバンドルを確かめるには次を実行します。

```bash
pnpm --filter @be-music/app-scoreboard exec cf build
```

リソースは Be-Music のアカウントに作成済みです（D1 と R2 を APAC に、環境ごとに 1 つずつ）。D1 の id は
環境変数 `SCOREBOARD_D1_PRODUCTION_ID` と `SCOREBOARD_D1_PREVIEW_ID` から読みます（`scripts/cloudflare/env.ts`）。新しい環境では作成して、その環境の変数に id を設定します。

```bash
pnpm exec cf d1 create --name scoreboard-preview --primary-location-hint apac
```

```bash
pnpm exec cf r2 buckets create --name scoreboard-preview --location-hint apac
```

### Secrets

本番の認証は [Accounts](../../docs/services.ja.md#3-ログイン) が所有します。この Worker に必要なのは、ホスト専用の OIDC Cookie を暗号化する `SESSION_SECRET` です。外部ログインの秘密値と署名鍵は Accounts に置き、古い Better Auth は localhost のテスト・開発だけで使います。

1Password の `my.1password.com` にある `be-music` Vault の `cloudflare-scoreboard-oidc/credential`（本番）と `cloudflare-scoreboard-preview-oidc/credential`（プレビュー）に保存します。`secrets/<環境>.env.tpl` は参照だけです。CLI にサインインした状態で `pnpm --filter @be-music/app-scoreboard run secrets:preview` を実行すると、値を表示せずに設定します。`SESSION_SECRET` の変更で切れるのは、このアプリのログインだけです。

アカウントに触る操作は、対象アカウントを明示して `cf` で行います。

`cloudflare.config.ts` で宣言した secret はデプロイのたびに必須です。新しい Worker の最初のデプロイではファイルで渡す必要があります（`cf deploy --secrets-file`）。名前付きパイプを使えば値をディスクに書かずに済みます。

```bash
d=$(mktemp -d) && mkfifo -m 600 "$d/secrets" && (op inject -i secrets/preview.env.tpl > "$d/secrets" &) && pnpm exec cf deploy --mode preview --secrets-file "$d/secrets"; rm -rf "$d"
```

以降のデプロイでは設定済みの secret が引き継がれます。

| Secret           | 用途                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET` | アプリ・環境ごとに異なる 32 文字以上のランダムな値。OIDC Cookie を暗号化する                                                                                   |
| `MODERATOR_SUBS` | 任意の Worker シークレット。環境ごとに Accounts の subject ID をカンマ区切りで設定します。未設定でも通報は保存されますが、管理画面には誰もアクセスできません。 |
| `VAPID_KEY`      | 任意の Worker シークレット。Push 通知の署名に使います（[作り方](../../docs/services.ja.md#8-通知)）。未設定なら、通知はベルの一覧にだけ出ます。                |

## データベース

スキーマは `src/db/schema.ts` にあります。変更したらマイグレーションを生成してコミットします。

```bash
pnpm --filter @be-music/app-scoreboard run db:generate
```

マイグレーションはデプロイより先に実行するので、動いている旧コードと両立させます（追加 → 切り替え → 削除）。

```bash
pnpm --filter @be-music/app-scoreboard run db:migrate:preview
```

## デプロイ

環境は、どのサービスとも同じく 2 つです（docs/services.ja.md 2 章）。`main` が本番、`devel` がプレビューです。

| 環境       | Worker               | ホスト                            | D1                   | R2                   |
| ---------- | -------------------- | --------------------------------- | -------------------- | -------------------- |
| 本番       | `scoreboard`         | `scoreboard.be-music.app`         | `scoreboard`         | `scoreboard`         |
| プレビュー | `scoreboard-preview` | `scoreboard.preview.be-music.app` | `scoreboard-preview` | `scoreboard-preview` |

`main` か `devel` に push するたびに、Deploy ワークフロー（`.github/workflows/deploy.yml`）が動きます。その環境の D1 に
マイグレーションを適用してから、Dashboard、Registry、この Worker、Player の順にデプロイします。この Worker は
Dashboard の Accounts でサインインし、Registry をバインドしていて、Player はこの Worker をバインドしているためです。

```mermaid
flowchart TD
  push([push]) --> branch{ブランチ}
  branch -->|main| prod
  branch -->|devel| prev
  subgraph prod[scoreboard]
    m1[db:migrate:production] --> d1[deploy]
  end
  subgraph prev[scoreboard-preview]
    m2[db:migrate:preview] --> d2[deploy:preview]
  end
```

`deploy` と `deploy:preview` は、ページのアセットを生成してから `cf deploy` で Worker をビルドしてデプロイします。手で
デプロイするときは、このパッケージで同じコマンドを実行します。新しい Worker にはまだ secret がないので、最初の
デプロイでは `--secrets-file` で渡します（例: `cf deploy --secrets-file <(op inject -i secrets/production.env.tpl)`）。

この Worker は、自分のホストでページと API を配信します。認証と OIDC の ID 発行は Accounts が受け持ち、Scoreboard は `@be-music/service-auth-client` を使い、自分のホストだけに有効なセッション Cookie を持ちます。サービス間でセッション Cookie は共有しません。[ログイン](../../docs/services.ja.md#3-ログイン)を参照してください。

## ページ

Hono のルートは `@be-music/service-web-theme/server` を通して Lit テンプレートを描画し、Tailwind CSS v4 と [Basecoat](https://basecoatui.com) でスタイルを付けます。認証、アカウントの表示、ヘッダー、言語の共通ビューは service theme から使い、ブラウザーのコンポーネントは `/client` エントリーを使います。htmx がリクエストと部分遷移を担い、Lit が管理するステータスのコンポーネントは Shadow DOM で子要素をモーフィングから隔離します。`src/pages/app.css` は `src/pages/styles.generated.ts` にコンパイルされ、`/assets/app.<hash>.css` から配信されます。

スタイルシート、アイコン、シェアカードのフォント、クライアントスクリプト（`src/pages/*.generated.ts`）は生成物で、git には入れません。
`pnpm install`、`dev`、デプロイ、テストの前に生成されます。`cf dev` の実行中にページのクラス、アイコン、`client/`
を変えたら作り直します。

```bash
pnpm --filter @be-music/app-scoreboard run generate
```

`build:css`、`build:icons`、`build:fonts`、`build:client` はそれぞれ 1 つだけ作ります。シェアカードの英数字は [Inter Tight](https://github.com/rsms/inter)（SIL Open Font License 1.1）で、`/assets/` から配信します。

### アイコン

ページのアイコンは `src/pages/icons/icon.svg` です。ブラウザのタブにはこれがそのまま表示されます。ホーム画面用（180 px）と Web アプリマニフェスト用（192 / 512 px）のアイコンはこの SVG から描画します。アイコンを変えるときは SVG を差し替えて、作り直します。

```bash
pnpm --filter @be-music/app-scoreboard run build:icons
```

アイコンは `src/pages/icons.generated.ts` にまとめられ、`/manifest.webmanifest` と並んで `/assets/<名前>.<hash>.<拡張子>` から配信されます。SVG の隣に手描きの PNG（`apple-touch-icon.png`、`icon-192.png`、`icon-512.png`）を置くと、描画したものの代わりにそちらを使います。

## テスト

`pnpm test` で、ワークスペースのほかのテストと一緒にこのパッケージのテストも実行されます。API のテストは Miniflare の
本物の D1 / R2 binding で Hono アプリを動かすので、マイグレーションも確かめます。
