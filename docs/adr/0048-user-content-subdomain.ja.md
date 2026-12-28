[English version](./0048-user-content-subdomain.md)

# ユーザーのファイルをサイトのサブドメインから配信する

ユーザーが Registry にアップロードしたファイルは信頼できません。そのため[サービスと環境](../services.ja.md) §4 は、`be-music.app` とは別の登録ドメインから配信することを求めていました。別の site にあれば、中身が何であれ、サービスの Cookie やページには届きません。ただし、そのためにはもう 1 つドメインと zone が要ります。無料で Cloudflare の中だけで済む `workers.dev` は配信に向きません。Cache API が動かず、Browser Integrity Check を切れないのでライブラリ既定の `User-Agent` を送るクライアントが弾かれ、Cloudflare も本番での利用を勧めていません。

公式の環境は、ユーザーのファイルを `usercontent.be-music.app` から、プレビューでは `usercontent.preview.be-music.app` から配信します。サブドメインはサービスと同じ site になるので、次の条件を満たしている間だけ認めます。

- **ほかのものを配信しないホスト**: 配信ホストは `/releases/…` だけに答え、Registry のホストはそのパスを配信しません。配信ホストは Cookie を発行せず、Accounts も呼びません（応答する Registry Worker 自体は Accounts への binding を持ちます）。
- **実行させない**: HTML、SVG、XML など、スクリプトを実行しうる形式は配信しません。すべての応答に `X-Content-Type-Options: nosniff` と `Content-Security-Policy: default-src 'none'; sandbox` を付け、ダウンロードには `Content-Disposition: attachment` を付けます。
- **ホスト専用の Cookie**: サービスと Accounts の Cookie のうち、認証情報を持つものとサインインの処理に使うものは、すべて `__Host-` 付きにして、サブドメインから上書きできないようにします。設定を覚えておくだけの Cookie（ページの言語、Scoreboard の ruleset、Registry の著者ページでどの publisher として操作するか）には付けなくてもかまいません。サービスは知っている値だけを受け付け、アカウントに何が許されるかはリクエストごとに確かめるからです。サインインの状態を共有する Cookie には付けられませんが、この Cookie は何の権限も与えません（[ADR 0050](./0050-shared-sign-in-state.ja.md)）。Better Auth には専用の設定がないので、Accounts は Better Auth の Cookie の接頭辞に `__Host-` を含め、Better Auth 自身の `__Secure-` 接頭辞を切ります。プラグインがパスを限定する Cookie は、`__Host-` が求める `Path=/` に書き換えます（`packages/app-dashboard/src/accounts/cookies.ts`）。名前が変わるので、すべてのアカウントが一度サインアウトされます。
- **Origin の完全一致**: `SameSite` は配信ホストとサービスを分けないので、状態を変えるリクエストは従来どおり `Origin` の完全一致で守ります（[ADR 0009](./0009-accounts-profiles.ja.md)）。
- **評判を守る**: 悪意のあるアップロードで `be-music.app` 全体が危険なサイトと判定されるおそれがあります。原本のアーカイブを検査し、ドメインへの警告を監視し、通報されたリリースはすぐ取り下げます。

ホストは `USER_CONTENT_DOMAIN` で指定します。`SITE_DOMAIN` のサブドメインなら、プレビューはプレビューのサイトの下（`usercontent.preview.<SITE_DOMAIN>`）になります。`scripts/cloudflare/env.ts` は、`SITE_DOMAIN` そのもの、サービスのホスト、プレビューのサイトの下のホストを拒否します。`SITE_DOMAIN` とは別のドメインも引き続き使え、プレビューは `preview.<domain>` になるので、セルフホストのインスタンスはより厳しい分離を選べます。未設定なら、Registry 自身のホストがファイルを配信します。

プレビューの配信ホストは、`*.preview.be-music.app` を覆う Cloudflare Access のアプリケーションに含まれますが、ブラウザー以外のプレイヤーは Access にサインインできません。そこで、Bypass のポリシーを持つ専用の Access アプリケーションを置きます（[サービスと環境](../services.ja.md) §2.1）。プレビューのほかの部分は Access の内側のままです。

## 検討した選択肢

- **別の登録ドメイン**: 最も強く分離でき、守るべき条件もありません。ただし、もう 1 つドメインを買って更新し、アカウントに追加する必要があります。
- **`workers.dev`**: 無料で Cloudflare の中だけで済み、Public Suffix List に載っているので別の site になります。上の理由で採りませんでした。知らないホストをすべて拒否しないかぎり、Registry のバージョン別プレビュー URL も開いてしまいます。
- **Registry 自身のホスト**: `USER_CONTENT_DOMAIN` のないインスタンスの動作です。アップロードされたファイルが著者ページやそのセッションと同じ origin になるので、Content-Type を誤ったときにセッションを守るものは応答ヘッダーだけになります。
- **公開の R2 バケット（`r2.dev` または custom domain）**: 前段に Worker がないので、取り下げ、保留、非公開や限定公開のリリースを守れません。
