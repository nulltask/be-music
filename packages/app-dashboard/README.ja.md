[English version](./README.md)

# @be-music/app-dashboard

非公開の Be-Music サービスダッシュボードと Accounts サービス（ログイン、パスキー、連携プロバイダーを扱う OIDC プロバイダー）です。専用の D1 を持つ 1 つの Cloudflare Worker として動き、ほかのサービスは [`@be-music/service-auth-client`](../service-auth-client/README.ja.md) を通じてここでログインします。

トップページ（`/`）は、ログインしているかどうかに関係なく、Be-Music とそのサービスを紹介します。`src/introduction.ts` が描画し、文言は `src/introduction-copy.ts` に日本語と英語で置いています。スクリプトは使いません。検索エンジンに登録を許すのは `be-music.app` だけです。

Worker には静的アセットがありません。`build:client` が `assets/` の画像とアプリのアイコンを `src/images.generated.ts` に書き出し、Worker が内容のハッシュを名前に含むパスで配信します。Play の画面写真は、Synesthesia スキンでデモ用の譜面をオートプレイしたものです。差し替えるときは `play-1920.webp`（1920 × 1080）と `play-960.webp`（960 × 540）を書き出します。写真の上に続くレーンとノーツは `src/introduction-lanes.ts` が描き、左右の背景は `@be-music/service-web-theme` の `introduction.css` が写真と同じ色で塗ります。写真を差し替えたら、両方の位置と色を測り直してください。

Scoreboard と Registry の画像は、実際のページをデモ用のデータで表示し、幅 730 ピクセル、2 倍の解像度で撮ったものです。`scoreboard-ja-dark.webp` のように、言語と配色ごとにファイルがあります。

ダッシュボードのページ（`/dashboard`）は各サービスへリンクします。Scoreboard と Registry のカードには、サインイン中のアカウントのそれぞれの要約が出ます。要約はページのスクリプト（`/assets/dashboard.js`）がブラウザーで各サービスから読みます。読めなくてもページは動きます（[ADR 0047](../../docs/adr/0047-dashboard-reads-registry-summary.ja.md)）。

[サービスと環境](../../docs/services.ja.md) と [ADR 0039](../../docs/adr/0039-accounts-in-dashboard.ja.md) を参照してください。

## スクリプト

`pnpm --filter @be-music/app-dashboard run <script>` で実行します。

| スクリプト                                     | 用途                                                       |
| ---------------------------------------------- | ---------------------------------------------------------- |
| `deploy` / `deploy:preview`                    | クライアントを build して Worker をデプロイ                |
| `db:migrate:production` / `db:migrate:preview` | D1 のマイグレーションを適用                                |
| `secrets:production` / `secrets:preview`       | Worker のシークレットを登録                                |
| `build:client`                                 | ブラウザ用クライアントと画像を build（`prepare` でも実行） |
