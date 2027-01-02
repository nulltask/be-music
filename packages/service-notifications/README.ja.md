[English version](./README.md)

# @be-music/service-notifications

Registry と Scoreboard の通知を扱います。通知の保存、ヘッダーのベルの一覧、Push 通知の設定ページ、Web Push での配信を担当します。利用者から見た動作と鍵の設定方法は[サービスと環境](../../docs/services.ja.md#8-通知)に、設計の理由は [ADR 0080](../../docs/adr/0080-notifications-per-service.ja.md) にあります。

```mermaid
flowchart LR
  change["サービスでの変更"] -->|noticeStatement| row[("notification")]
  row --> bell["ヘッダーのベル"]
  row -->|"deliverPushes（Cron Trigger）"| check{"未読で、種類がオフになっていないか"}
  check -->|はい| push["各ブラウザの Push サービス"]
  push --> worker["/sw.js が表示する"]
  check -->|いいえ| done["Push しない"]
```

| エントリー | 使う側        | 内容                                                                                       |
| ---------- | ------------- | ------------------------------------------------------------------------------------------ |
| `.`        | Worker        | 保存（`noticeStatement`）、配信（`deliverPushes`）、ページからのリクエスト、Service Worker |
| `./page`   | Worker        | Push 通知の設定ページ                                                                      |
| `./client` | ブラウザ      | ページとベルのカスタム要素と `stopPushForSignOut`                                          |
| `./schema` | Worker の ORM | 3 つのテーブル。各サービスのスキーマから再エクスポートし、マイグレーションで作ります       |

## 種類を増やす

通知の文面は各サービスが持ちます。種類は次の手順で増やします。

1. 出来事が起きる場所で `Notice` を作ります。`item` には文面に必要な値だけを入れ、出来事を表す `key` を付けます。同じ `key` をもう一度渡しても、何も増えません。
2. その文を、変更と同じバッチか、変更の直後に実行します。通知する相手がいないこともあるので、通知の結果を条件にする文は置かないでください。
3. サービスの `describeNotification` と `kindLabels` に、種類と文面を加えます。ベルと Push は同じ文面を使います。

`groupKey` は、まとめる範囲を決めます。同じグループの出来事は、Push を送るまで 1 件の通知に加わります。`delayMs` は、続きを待つために Push を遅らせます。`quietMs` を指定すると、同じグループの通知を最近受け取ったアカウントには通知しません。

## 鍵

`node scripts/generate-key.ts` は、新しい `VAPID_KEY` をパイプに出力します。ターミナルには表示しません。
