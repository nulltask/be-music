[English version](./0047-dashboard-reads-registry-summary.md)

# Registry の要約は Dashboard のページがブラウザーで読む

Dashboard は各サービスの要約（glance）を並べます。Registry については、サインイン中のアカウントの作業中のドラフト、失敗したジョブ、公開数、未対応の報告、フォロー中のカタログを示し、Registry のページへリンクします（[Registry 仕様](../registry-spec.ja.md) §3.1）。Registry はすでに Accounts への Service Binding を持ち、Accounts は Dashboard Worker で動いています（[ADR 0039](./0039-accounts-in-dashboard.ja.md)）。Dashboard から Registry への binding を足すと、二つの Worker が互いに依存します。これは [ADR 0009](./0009-accounts-profiles.ja.md) が避けた循環です。

Dashboard のページがブラウザーから要約を読みます。

- **Registry 自身のセッション**: ページのスクリプトが Registry の `GET /v0/me/summary` を `credentials: 'include'` で呼びます。Registry のセッション Cookie は host-only で `SameSite=Lax` です。`be-music.app` と `registry.be-music.app` は同じサイトなので、ブラウザーは Cookie を送ります。Registry は Accounts の issuer のオリジンにだけ `Access-Control-Allow-Origin` と `Access-Control-Allow-Credentials` を返します。401 にも同じヘッダーを付けるので、ページは Registry にサインインしていない場合と Registry が応答しない場合を区別できます。
- **同じアカウントだけ**: 要約は自分のアカウント（`accountId`、OIDC の `sub`）を名乗ります。ページは、それが Dashboard にサインインしているアカウントと一致するときだけ表示し、一致しなければ Registry へのサインインを促します。
- **描画時に依存しない**: Dashboard Worker は、Registry へのリンクと空のルートを持つカードを描画します。スクリプトがそこを埋めます。待つのは最大 5 秒で、Registry が応答しなければリンクだけが残ります。ページの CSP は `connect-src` を Registry にだけ許可します。（その後、同じ方法で要約を読む Scoreboard にも許可しました。）

```mermaid
sequenceDiagram
  participant B as ブラウザー
  participant D as Dashboard
  participant R as Registry
  B->>D: GET /
  D-->>B: 空の Registry カード付きのページ
  B->>R: GET /v0/me/summary（Cookie）
  R-->>B: 要約または 401（CORS）
  B->>B: accountId が一致すれば描画
```

Registry に一度もサインインしていないアカウントには、リンクと、Registry でのサインインを促す一文が表示されます。Dashboard がアカウントの代わりに Registry へサインインすることはありません。

## 検討した選択肢

- **Dashboard から Registry への Service Binding**: サーバー側の 1 回のリクエストで済み CORS も不要ですが、Worker 間に循環ができ、Dashboard の描画が Registry を待ちます。
- **Dashboard が Registry 向けのアクセストークンを発行する**: Dashboard は issuer なので、Registry の audience のトークンでネットワーク越しに API を呼べます。binding は避けられますが、ほかのサービス向けのトークン発行をページの描画に持ち込み、やはり Registry を待ちます。
- **Registry が Dashboard に集計を送る**: 読むときは互いに独立しますが、Registry がすでに持つ数字のために、Dashboard に保存先と書き込み経路が増えます。
