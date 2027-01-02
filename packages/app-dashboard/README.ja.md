[English version](./README.md)

# @be-music/app-dashboard

非公開の Be-Music サービスダッシュボードと Accounts サービス（ログイン、パスキー、連携プロバイダーを扱う OIDC プロバイダー）です。専用の D1 を持つ 1 つの Cloudflare Worker として動き、ほかのサービスは [`@be-music/service-auth-client`](../service-auth-client/README.ja.md) を通じてここでログインします。

トップページ（`/`）は、ログインしているかどうかに関係なく、Be-Music とそのサービスを紹介します。`src/introduction.ts` が描画し、文言は `src/introduction-copy.ts` に日本語と英語で置いています。スクリプトは使いません。検索エンジンに登録を許すのは `be-music.app` だけです。

Worker には静的アセットがありません。`build:client` が `assets/` の画像とアプリのアイコンを `src/images.generated.ts` に書き出し、Worker が内容のハッシュを名前に含むパスで配信します。Play の画面写真は、Synesthesia スキンでデモ用の譜面をオートプレイしたものです。差し替えるときは `play-1920.webp`（1920 × 1080）と `play-960.webp`（960 × 540）を書き出します。その下の小さい 3 枚は 960 × 540 です。選曲画面と練習の小節を選ぶ画面は `play-select-ja.webp` のように言語ごとに用意し、表示が言語で変わらないリザルト画面は `play-result.webp` だけです。クリックすると拡大表示するので、それぞれに `-large` を付けた 1600 × 900 のファイルも用意します。拡大した画面写真を同じサービスの中で切り替えるのは、トップページのスクリプト（`/assets/introduction.js`）です。開閉はスクリプトがなくても動きます。

Scoreboard と Registry の画像は、実際のページをデモ用のデータで表示し、2 倍の解像度で撮ったものです。`scoreboard-ja-dark.webp` のように、言語と配色ごとにファイルがあります。幅が 640 ピクセル未満の画面には、`scoreboard-mobile-ja-dark.webp` のような別の画像を表示します。メインの画像は幅 730 ピクセル、狭い画面用は幅 390 ピクセルで撮ります。その下の小さい 3 枚は、16:9 の 1600 × 900（`scoreboard-plays-ja-dark.webp`）と、狭い画面用の 3:4 の 780 × 1040（`scoreboard-plays-mobile-ja-dark.webp`）です。Registry のページのプレビューは、再生中で、再生 UI が見えている状態で撮ります。再生 UI は、最後の入力から 3 秒で隠れます。`build:client` は画像の寸法をファイルから読み取り、非可逆の WebP だけを受け付けます。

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
