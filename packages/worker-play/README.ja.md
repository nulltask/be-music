[English version](./README.md)

# @be-music/worker-play

Cloudflare Workers で動くプレイヤー配信用の Worker です。build した player（[`@be-music/app-play`](../app-play/README.ja.md)）を Static Assets で配信し、OIDC セッション、プレイヤーの設定、Scoreboard の API への転送、URL・メディアのプロキシを扱います。ffmpeg core と、KaleidBeat の `.bmd` 譜面用の既定の SoundFont を R2 から返す処理も受け持ちます。

[サービスと環境](../../docs/services.ja.md) を参照してください。

## リンクプレビュー

Worker は、プレイヤーのページに Open Graph のタグを加えます（`src/link-preview.ts`）。リリース、コース、リプレイを ID で開くリンク（`?release=`、`?course=`、`?replay=`）には、Registry または Scoreboard が描いた画像を使います。そのほかのリンクには、プレイヤー共通の画像 `link-preview.png` を使います。この画像は `pnpm --filter @be-music/app-play run build:link-preview` で描きます。埋め込み用のページにはタグを付けません。

## ライブラリの表示設定

`GET /api/library-preferences` はサインイン中のアカウントの版番号 `revision` と、配列 `folders`、`excluded` を返します。初期値は版番号 0 と空の配列です。`PUT` は現在の版番号と両方の配列を 1 MiB 以内の JSON で送ります。どちらもセッションに一致する `be-music-library-owner` ヘッダーが必要で、書き込みは同一オリジンに限ります。保存先はセッションで決まります。両方の配列を空にしたときも、保存に成功すると版番号が上がります。HTTP 409 の場合は現在の設定を再取得し、アカウントの一致を確認してから反映します。

まずプレビューで旧購読と移行後のデータをアカウント・対象・登録日時で照合し、別のブラウザで非表示の譜面を戻せることを確認します。切り戻す場合はローカルのコピーと R2 の専用オブジェクトを残します。対象環境のデプロイ時に `LIBRARY_PREFERENCES_SYNC=off` を指定すると読み書きを一時停止し、HTTP 503 を返します。旧クライアントでのオプション保存は継続できます。以前の Worker に戻すか同期を再開したら、ライブラリを更新し版番号を確認します。競合しない変更は最新版に対して一度再送します。ログイン中の設定保存では、任意の `be-music-settings-base` ヘッダーで前回同期した時刻を送ります。時刻が古い場合は HTTP 409 を返し、お気に入りの変更を最新版に反映できるようにします。

## デプロイ

`main` と `devel` に push すると、すべてのサービスが本番とプレビューにデプロイされます（`.github/workflows/deploy.yml`）。Player を手でデプロイするには次を実行します。

```bash
pnpm --filter @be-music/app-play run cf:r2:push # ffmpeg core を手で R2 へ upload
pnpm --filter @be-music/app-play run cf:r2:push:soundfont # 既定の SoundFont の作り方が変わったとき: build して R2 へ upload
pnpm --filter @be-music/worker-play run deploy                # 本番、play.be-music.app
pnpm --filter @be-music/worker-play run deploy:preview        # プレビュー、play.preview.be-music.app
```

`deploy` は player を build して `cf deploy` を実行します。ffmpeg core（`ffmpeg-core.wasm` / `ffmpeg-core.js`）は Static Assets の 1 file あたりの上限を超えるので、R2 に `@ffmpeg/core` のバージョンごとのフォルダーで置き、Worker 経由で配信します。バケットにないバージョンは、デプロイのワークフローがアップロードします。既定の SoundFont（`/soundfont/`）も同じバケットにあり、バケットに現行のビルドがないときに、デプロイのワークフローがビルドしてアップロードします。手で行うには `cf:r2:push:soundfont` を使います（`ffmpeg` が必要）。理由は [ADR 0057](../../docs/adr/0057-bmd-synthesis.ja.md) にあります。
