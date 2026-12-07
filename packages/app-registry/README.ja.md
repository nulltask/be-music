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

draft、アップロード、scan、release、作者向けページは、実装順序（仕様の §12）の次の段階で追加します。

## 準備

D1 のデータベース（`cf d1 create registry`、`cf d1 create registry-preview`）を作り、ID を `REGISTRY_D1_PRODUCTION_ID` と `REGISTRY_D1_PREVIEW_ID`（`.env.cloudflare`）に入れます。R2 のバケット `registry-staging`、`registry-artifacts` と、それぞれの `-preview` を作り、`SESSION_SECRET` を `cf secret put` で設定します。`registry` の OIDC クライアントは、Dashboard が `SERVICE_NAMES`（`scripts/cloudflare/env.ts`）から登録します。

## データベース

`pnpm db:generate` は `src/db/schema.ts` からマイグレーションを書き出します。`pnpm db:migrate:local`、`db:migrate:preview`、`db:migrate:production` で適用します。

## テスト

`pnpm test --project @be-music/app-registry` は、workerd の D1（Miniflare）と偽の Accounts を使って API をテストします。
