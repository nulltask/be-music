[English version](./services.md)

# サービスと環境

> ステータス: Dashboard・Accounts・Player・Scoreboard・Registry・Donate に本番とプレビューがあります。Accounts は Dashboard の Worker の中で Dashboard のホストに置き、認証を所有して OIDC の ID を発行します。アプリの Cookie はホスト専用です。Registry の本番は 2026-12-29 に、受け付けを停止した状態で公開しました（[Registry の運用](./registry-operations.ja.md) §4）。Editor は未実装です。

## 1. サービス

Be-Music は、サービスごとに 1 つの Worker に分け、それぞれ専用のサブドメインに置きます。どのサービスも、同じ
Be-Music のアカウントでログインします。

| サービス   | 本番のホスト              | 役割                                                                                                                 |
| ---------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Dashboard  | `be-music.app`            | トップは Be-Music の紹介。`/dashboard` はログインしたユーザーのホームで、各サービスへ移動できる                      |
| Accounts   | `be-music.app`            | ログイン、アカウント、パスキー。ほかのすべてのサービスが使う OIDC プロバイダー。Dashboard の Worker の一部           |
| Player     | `play.be-music.app`       | ブラウザで動くプレイヤー                                                                                             |
| Scoreboard | `scoreboard.be-music.app` | ランキング                                                                                                           |
| Registry   | `registry.be-music.app`   | ユーザーが譜面・楽曲・コース・段位認定を登録する。それぞれ公開・非公開・限定公開（リンクを知っている人だけ）を選べる |
| Editor     | `edit.be-music.app`       | BMS / bmson のエディタ。Registry で公開したり、BMS / bmson としてローカルに書き出したりできる                        |
| Donate     | `donate.be-music.app`     | サーバー代とインフラ費用のための寄付                                                                                 |

```mermaid
flowchart LR
  subgraph clients[OIDC クライアント]
    P[Player]
    L[Scoreboard]
    R[Registry]
    E[Editor]
    D[Donate]
  end
  subgraph worker[Dashboard の Worker]
    H[Dashboard]
    A[Accounts]
  end
  clients -->|ログイン| A
  E -->|公開| R
  P -->|譜面を取得| R
  P -->|スコア送信| L
  R -->|ファイル配信| C[ユーザーのファイル用ドメイン]
```

- Editor は、ローカルへの書き出しならログインなしで使えます。Registry での公開にはアカウントが要ります。
- Registry の設計の草案は [Be-Music Registry 実装仕様](./registry-spec.ja.md) にあります。
- コースと段位認定は、譜面を [Be-Music Fingerprint](./fingerprint-spec.ja.md) で参照します。Scoreboard と同じキーです。
- 寄付で機能は解放しません。支援者は、本人が同意した場合だけ、感謝として名前を載せます。

## 2. 環境

どのサービスにも、本番とプレビューの 2 つの環境があります。Worker、データベース、バケット、secret、アカウントの
どれも共有しません。

| サービス   | 本番                      | プレビュー                        | Worker（本番 / プレビュー）         |
| ---------- | ------------------------- | --------------------------------- | ----------------------------------- |
| Dashboard  | `be-music.app`            | `preview.be-music.app`            | `dashboard` / `dashboard-preview`   |
| Accounts   | `be-music.app`            | `preview.be-music.app`            | `dashboard` / `dashboard-preview`   |
| Player     | `play.be-music.app`       | `play.preview.be-music.app`       | `play` / `play-preview`             |
| Scoreboard | `scoreboard.be-music.app` | `scoreboard.preview.be-music.app` | `scoreboard` / `scoreboard-preview` |
| Registry   | `registry.be-music.app`   | `registry.preview.be-music.app`   | `registry` / `registry-preview`     |
| Editor     | `edit.be-music.app`       | `edit.preview.be-music.app`       | `edit` / `edit-preview`             |
| Donate     | `donate.be-music.app`     | `donate.preview.be-music.app`     | `donate` / `donate-preview`         |

- **Worker の名前**は `<service>` と `<service>-preview` の形にします。ストレージ（D1、R2、KV）は、名前を変えられない
  ものは今の名前のままで構いません。
- **ブランチ**: どのサービスも、GitHub Actions で `main` を本番に、`devel` をプレビューにデプロイします。

```mermaid
flowchart LR
  M[main] --> PR[本番<br/>*.be-music.app]
  V[devel] --> PV[プレビュー<br/>*.preview.be-music.app]
```

- **ほかのブランチ**はデプロイせず、プレビュー URL もありません。ログインできるのは本番とプレビューの固定 URL だけです。デプロイ先を追加する場合は、クライアントと戻り先を完全一致で登録します。

- **外部サービス**は、プレビュー用の認証情報を別に持ちます。Discord と Google の OAuth アプリはプレビュー用を作り、
  `donate-preview` は Stripe のテストモードの鍵を使います。Discord のリダイレクト URI は、本番が
  `https://be-music.app/api/auth/callback/discord`、プレビューが
  `https://preview.be-music.app/api/auth/callback/discord` です。Google のリダイレクト URI は、本番が
  `https://be-music.app/api/auth/callback/google`、プレビューが
  `https://preview.be-music.app/api/auth/callback/google` です。
- **公開範囲**: プレビューのホストは Cloudflare Access で保護します（2.1 節）。検索エンジンも Access の内側には入れません。
  一部を公開したままにする Player と Registry は、配信ホストを含むプレビューのすべての応答に `X-Robots-Tag: noindex`
  を付けます。例外は、Worker を通らない Player の Web フォント（6 節）だけです。
- **証明書**: `play.preview.be-music.app` のように `be-music.app` の 2 階層下のホストは、ゾーンのユニバーサル証明書
  （`*.be-music.app`）の対象外です。Worker のカスタムドメインはホスト名ごとに証明書を発行するので、最初のプレビューの
  ホストで確認します。

### 2.1 プレビューへのアクセス

プレビューを開けるのは許可した人だけです。1 つの Cloudflare Access アプリケーションが `preview.be-music.app` と
`*.preview.be-music.app` を覆い、そのポリシーは 1 つのルールグループにあるメールアドレスだけを許可します。ログイン方法は GitHub か、
メールに届くワンタイムコード（One-time PIN）なので、GitHub アカウントのないテスターも開けます。本番は公開のままです。

```mermaid
flowchart LR
  U[ブラウザー] --> A{Cloudflare Access}
  A -->|許可| W[プレビューの Worker]
  subgraph workers[プレビューの Worker]
    P[play-preview] -.->|Service Binding| D[dashboard-preview]
    L[scoreboard-preview] -.->|Service Binding| D
  end
```

- **Worker 間の通信**は Access を通りません。リライングパーティーは Accounts（OIDC の discovery、token、JWKS）に、
  公開ネットワークではなく Dashboard Worker への `ACCOUNTS` Service Binding で届きます（`@be-music/service-auth-client`）。
  binding のない Worker は `fetch` を使うので、Access に止められます。別リポジトリの Donate も、プレビューのホストを
  Access の下に入れる前に同じ binding が要ります。
- **ほかの入り口はありません**: `play-preview`、`scoreboard-preview`、`dashboard-preview`、`registry-preview` は
  `workers.dev` とバージョンのプレビュー URL を切っており、カスタムドメインでだけ応答します。
- **Web アプリのマニフェスト**は資格情報つき（`crossorigin="use-credentials"`）で取得するので、Access の下でも
  プレイヤーをインストールできます。
- **公開のままにするホストが 1 つ**: プレビューの配信ホスト（`usercontent.preview.be-music.app`）には、Bypass の
  ポリシーを持つ専用の Access アプリケーションを置きます。このホストに限って、ワイルドカードより優先されます。
  ブラウザー以外のプレイヤーは公開されたファイルを匿名で読み、Access にサインインできないためです。このホストが
  配信するのは、公開済みのリリースのファイルだけです（[ADR 0048](./adr/0048-user-content-subdomain.ja.md)）。
  `USER_CONTENT_DOMAIN` がサイトのサブドメインのとき、`access-apply.ts` がこれを作ります。
- **Registry の 4 つのパスも公開のまま**: `registry.preview.be-music.app/v0/*`、`/preview/*`、`/bemuse/*`、`/tables/*`
  には、同じ Bypass のポリシーを持つ Access アプリケーションを置きます。プレイヤーは Registry の API と下書きの
  プレビューリンクを、Bemuse は Bemuse カタログを、それぞれ自分のオリジンから読みますが、クロスオリジンの `fetch` は
  Access のセッションを運びません。beatoraja はブラウザーの外で難易度表を読むので、Access にサインインできません。
  Registry のほかのページと Accounts へのサインインは Access の下に残ります。API と、同じ `/tables/` の下にある難易度表の
  作者ページは、本番と同じようにリクエストごとに認可します。プレビューリンクは期限つきの署名トークンです。
- **Scoreboard の要約も公開のまま**: `scoreboard.preview.be-music.app/api/v0/me/summary` には、同じ Bypass の
  ポリシーを持つ Access アプリケーションを置きます。ダッシュボードのページが自分のオリジンからこれを読むためです。
  要約は Scoreboard のセッションにだけ応答し、Scoreboard のページと Accounts へのサインインは Access の下に残ります。
- **Player の埋め込みも公開のまま**: `play.preview.be-music.app/embed/*`、`/assets/*`、`/ffmpeg-core/*`、
  `/favicon.svg` には、同じ Bypass のポリシーを持つ Access アプリケーションを置きます。Registry の曲ページが埋め込みを
  iframe で表示しますが、別サイトの iframe は Access のセッションを持たず、Access のサインイン画面も iframe での表示を
  拒否するためです。これらのパスはプレイヤーの公開ビルドと埋め込みページで、埋め込みはサインインも記録もしません。
  プレイヤー本体のページ、URL プロキシ、Scoreboard の API は Access の下に残ります。
- **設定方法**: `scripts/cloudflare/access.ts` がアプリケーションとポリシーを定義し、
  `node scripts/cloudflare/access-apply.ts` がその内容を表示します。`--apply` を付けると作成または更新します。
  `CLOUDFLARE_ACCOUNT_ID`、`SITE_DOMAIN`、`CLOUDFLARE_API_TOKEN`（Access: Apps and Policies Edit と Access: Organizations, Identity
  Providers, and Groups Read）を環境変数か `.env.cloudflare` から読みます。初回の前に、Zero Trust で GitHub と
  One-time PIN のログイン方法（Settings → Authentication）と、次のルールグループを追加します。
- **開ける人の管理**: ルールグループ `Be-Music preview testers`（Zero Trust → Access controls → Policies → Rule groups）
  の Include ルールに、Emails セレクターで許可するメールアドレスを並べます。人の追加と削除はここで行います。
  スクリプトはグループを参照するだけで変更しないので、適用し直す必要はありません。メールアドレスは個人情報なので
  リポジトリに置きません。Access は招待を送らないので、テスターには URL を伝えます。グループから外すと新しいログインは
  できなくなります。残っているセッション（最長 1 か月）も終わらせるには、あわせてセッションを無効にします。

## 3. ログイン

Accounts サービスは OpenID Connect のプロバイダー（Better Auth）で、issuer は `https://be-music.app/api/auth` です。Dashboard の Worker の中で動き、Dashboard はそのセッションを直接読みます（[ADR 0039](./adr/0039-accounts-in-dashboard.ja.md)）。ほかのサービスはすべてそのクライアントで、それ
ぞれ自分のホストに自分のセッション Cookie を持ちます。サービス同士で Cookie を共有しないので、セルフホストのインスタンス
がサービスを互いに無関係なドメインに置いても、同じコードで動きます（5 章）。

```mermaid
sequenceDiagram
  actor U as ユーザー
  participant P as Player
  participant A as Accounts
  participant L as Scoreboard
  U->>P: 開く（未ログイン）
  P->>U: Accounts へリダイレクト（PKCE）
  U->>A: ログイン（Discord・Google・パスキー）
  A->>U: 認可コードを持って戻す
  U->>P: コールバック
  P->>A: コードをトークンに交換
  P->>U: Player 自身のセッション Cookie
  U->>L: Scoreboard を開く
  L->>U: Accounts へリダイレクト
  A->>U: ログイン済みなので、すぐに戻す
```

- **シングルサインオン**: Accounts にログインしていれば、ほかのサービスは画面を出さずにログインさせます。どのサービスも
  自分たちのクライアントなので、同意画面も出しません。
- **ユーザーの識別**: 各サービスは、ユーザーを `(issuer, sub)` の組で持ちます。issuer を残しておくと、あとでほかの
  インスタンスのアカウントでログインできるようにする余地が残ります。
- **ログイン方法**は Accounts だけが持ちます。設定済みの Discord・Google、パスキー、ゲストセッションに対応します。ターミナル向けのデバイス認可フローは今後の実装です。ログイン済みのアカウントは、アカウントページからパスキー、Discord、Google を後から紐付けられます。紐付けは同じアカウントのまま行われ、プロバイダのメールが違っていても足せます。
- **パスキー**は、環境ごとに 1 つの relying party ID に結び付けます。本番は `be-music.app`、プレビューは
  `preview.be-music.app` です。パスキーは Accounts が動く Dashboard のホストでしか使わないので、ほかのサービスがどこにあっても動きます。
- **サービス同士の呼び出し**はサーバーを通します。ブラウザは自分のサービスだけと通信し、そのサービスがユーザーのアクセス
  トークンを付けて、ほかのサービスの API を呼びます。呼ばれた側は Accounts の JWKS でトークンを検証するので、サービス
  同士でデータベースを共有せず、ログインが必要な呼び出しに CORS も要りません。誰でも読める読み取り専用の API は、CORS を
  許可して構いません。
- **セッションとログアウト**: 各アプリの暗号化された `__Host-be-music.session` Cookie は最大 10 分で、トークンの期限を超えません。トークンは HttpOnly Cookie とサーバー間通信だけで扱い、ブラウザのセッション API には識別情報だけを返します。ブラウザは 4096 バイトを超える Cookie を保存しないので、トークンには 1 つの値で済むもの（`TokenClaims`）だけを入れ、アカウントとともに増えるものは UserInfo の応答で返します。Cookie に入らないセッションはサインインの失敗として扱います。リフレッシュトークンは使いません。期限切れ後にそのアプリのページを開くと、Accounts のセッションがあるあいだは画面を出さずに自動で再ログインします。ログインを選んでも同じです。開いたままのページは、セッションが必要なリクエストの前に隠しフレームで更新します。Registry はリクエストが拒否されたとき、プレイヤーはプレイを送信する前と、それ以外のプレイヤー本人のためのリクエストが拒否されたか、ログアウト中のプレイヤー向けの答えが返ったときに更新します。更新後のセッションがページのアカウントのものであるときだけ、同じリクエストを送り直します。プレイヤーのページは cross-origin isolated なので、認可レスポンスに `Cross-Origin-Resource-Policy: same-site` を付けます。付けないと、フレーム内のリダイレクトがブロックされます。サービスが同じサイトのドメインにある場合は、そのドメインの Cookie 1 つでログイン状態を共有します（[ADR 0050](./adr/0050-shared-sign-in-state.ja.md)）。どこかでログインすると他のサービスも次のページ表示でログインし、どこかでログアウトすると Accounts を含むすべてのサービスが次のリクエストでログアウトします。ホストごとに別のサイトになる `workers.dev` では、アプリのログアウトはそのアプリだけに適用し、Accounts のログアウト後も各アプリのセッションは最大 10 分残ります。
- **ゲストのセッション**: ゲストにはログインし直す手段がないため、セッションがどれだけ古くてもパスキーを登録できます。保存済みのアカウントでは、1 日以内のセッションが必要です。アカウントを保存すると Accounts のセッションを新しいものに替えます。ログイン状態を共有する各サービスは、自分のセッションが切れるまでゲストとして表示し続けることなく、次のページ表示でアカウントを読み直します。ゲストが別のアカウントにログインできるサービスは、ログイン URL に `choose_account=1` を付けます。Accounts は同じゲストのまま戻さずにログインページを出し、ゲストのプレイはログインしたアカウントに移ります。
- **ログインにかけられる時間**: Accounts の署名付きリクエスト（`oauth_query`）は 10 分で切れます。切れていた場合は、ログインページとウェルカムが同じリクエストを作り直します。アプリ側は状態を 1 時間保持します。自動ログインが何らかの理由で失敗したときは、ログアウト状態でページを表示し、1 分間は試しません。
- **リダイレクト URI** は、プレビューを含めて完全一致で登録します。認可コードと S256 PKCE、`state`、`nonce`、issuer／audience の照合と ID トークンの署名検証を行います。自前の公開クライアントにはクライアントシークレットを持たせず、ほかのクライアントの登録も許可しません。API は送信先を限定した `be-music:api` スコープのアクセストークンを検証します。ID トークンは API の認証に使いません。Accounts はデプロイのたびに、クライアントと API リソースをコードの定義どおりに書き直します。以前の版が残した行も上書きするので、スコープや有効期間の変更は、マイグレーションなしで運用中のデータベースに反映されます。

### サインアップ後のウェルカム

アカウントを作成すると、Accounts の `/welcome` に次の 2 つの画面が表示されます。

1. **プロフィール**：表示名を入力します。仮の名前 `Anonymous` / `Player` は入力欄に入れません。詳細を開くと、ユーザー名（入力中に `GET /api/profile/handle` で確認）とアバターも変更できます。ゲストの場合はアバターだけを表示します。設定はあとに回せます。
2. **完了**：ログインを求めたアプリに戻ります。直接登録した場合は Play、Scoreboard、Registry、ダッシュボードから行き先を選べます。ゲストはここでパスキー、Google、Discord を追加できます。トップページからゲスト登録した場合は、そのまま Play に進めます。

```mermaid
flowchart LR
  signUp[サインアップ] --> check{設定済み?}
  check -->|いいえ| profile[プロフィール]
  profile --> finish[完了]
  finish -->|ゲストのみ・任意| link[ログイン方法を追加]
  link --> finish
  finish --> back[アプリに進む]
  check -->|はい| back
```

- **対象**：`onboarded_at` が空のプロフィール。完了画面が表示されたときに時刻を記録します（`POST /api/profile/onboarded`）。ウェルカムより前からあるプロフィールは迎え済みとして扱います（マイグレーション `0003`）。
- **ゲストアカウントを保存すると**もう一度迎えます。仮の名前 `Anonymous` は Scoreboard と同じく `Player` に変え、`onboarded_at` を空に戻して、保存したアカウントに名前を付けられるようにします（`onAccountKept`）。
- **入り口**：ログインページのスクリプトは、アプリのサインイン要求（`oauth_query`）を続ける前に新しいアカウントを `/welcome` へ送ります。認可コードはウェルカムのあとで作られます。`/account` と `/dashboard` もウェルカムへリダイレクトします。トップページはリダイレクトしません。`next` はこのホスト上のパスだけを受け付けます。
- **パスキーで始める**（ログインページ）は、ゲストアカウントを作ってすぐにパスキーを登録します。プレイヤーにゲストの段階を見せずに、パスキーでアカウントを始められます。パスキーを作成できなかったときは、いまはゲストアカウントであることをウェルカムで知らせます。

### ユーザー名

新しいアカウントには、`happy_note_0427` のように形容詞・名詞・4 桁の数字を並べたユーザー名を自動で割り当てます（`@be-music/service-avatar` の `generateHandle`）。変更のルールは `packages/app-dashboard/src/accounts/profiles.ts` で適用します。理由は [ADR 0071](./adr/0071-handle-changes.ja.md) にあります。

- **ゲスト**は自動生成のユーザー名を使います。パスキー、Google、Discord のどれかを追加すると、ユーザー名を選べます。
- **変更**できるのは 30 日に 1 回です。最初に選ぶときと、直前のユーザー名に戻すときは、待たずに変更できます。
- **直前のユーザー名**は、そのアカウントのために無期限で予約します。それより前のユーザー名は、使わなくなってから 180 日間予約します。
- **以前のユーザー名の URL** は、別のアカウントがそのユーザー名を使い始めるまで、現在のユーザー名に転送します。

変更できないとき、`PATCH /api/profile` は `403` を返します。エラーは `guest-handle` か `handle-change-too-soon` で、後者には `nextChangeAt` を付けます。

### 3.1 ユーザーの所有と移行

Accounts は専用の D1（`dashboard`／`dashboard-preview`）にユーザー、外部サービス連携、パスキー、セッション、署名鍵、OAuth クライアントの状態を持ちます。ログイン中に Scoreboard を呼びません。

Scoreboard はスコアを所有し、Accounts が所有する公開プロフィールの写しを持ちます（[データの管理先](#データの管理先)）。`oidc_identity` で `(issuer, subject)` とローカルのプレイヤー ID を対応させます。検証済みトークンから初回アクセス時に必要な行を作り、メールでは紐付けません。既存の対応付けは元のプレイヤー ID とスコアの所有者を維持します。トークンには統合したゲストの人数を入れ、一覧は Accounts の UserInfo の応答で返すので、アカウント連携時はそこからプレイを冪等に移し、Accounts にスコア DB へのアクセスを与えません。

Accounts を Dashboard の Worker に移したとき、データベースは空で作り直し、一度きりのユーザー・プロフィール移行スクリプトは削除しました（[ADR 0039](./adr/0039-accounts-in-dashboard.ja.md)）。以前の issuer `https://accounts.be-music.app/api/auth` で作られた Scoreboard の対応付けは、どのアカウントにも一致しません。

`legacy-auth.ts` は localhost のテスト・開発専用です。公開ホストでは OIDC 設定がなければ認証を拒否し、以前の共有 Cookie も受け付けません。

## 4. ユーザーのファイル

- ユーザーが Registry にアップロードしたファイル（BMS、音声、画像）は、ほかのものを配信しないホストから配信します。
  公式の環境では `usercontent.be-music.app`、プレビューでは `usercontent.preview.be-music.app` です。サイトのサブドメインなので、
  [ADR 0048](./adr/0048-user-content-subdomain.ja.md) の条件の下で認めます。スクリプトを実行しうるものを配信せず、
  Cookie を発行せず、サービスの Cookie はホスト専用にします。インスタンスは別の登録ドメインを使うこともできます。
- ファイルはすべて Registry の配信ハンドラーを通し、リリースの公開状態を確かめます。バケットは公開しません。
- BMS は他人の楽曲を使うことが多いので、Registry はアップロードを受け付ける前に、利用規約、削除依頼の窓口、通報の仕組み
  を用意します。

## 5. セルフホスト

ソースは公開していて、インスタンスはサービスを好きなホストで動かせます。公式のインスタンスが固定している値は、すべて
設定に出します。

| 設定                  | 意味                                                        |
| --------------------- | ----------------------------------------------------------- |
| `PUBLIC_ORIGIN`       | そのサービス自身のオリジン。コールバック URL もここから作る |
| `AUTH_ISSUER`         | Accounts の issuer（例: `https://example.com/api/auth`）    |
| `OIDC_CLIENT_ID`      | Accounts に登録したそのサービスのクライアント情報           |
| `PASSKEY_RP_ID`       | Accounts のみ。relying party ID（例: Dashboard のホスト）   |
| `USER_CONTENT_ORIGIN` | Registry のみ。アップロードされたファイルの配信元           |

- Accounts は、クライアントとリダイレクト URI の一覧を設定から読みます。
- Discord と Google は任意です。パスキーとゲストのセッションだけで始められます。Discord ログインは Accounts を動かす Dashboard Worker の
  `DISCORD_CLIENT_ID` と `DISCORD_CLIENT_SECRET` を読みます。公式インスタンスでは `be-music` Vault の `discord`
  （本番）と `discord-preview`（プレビュー）に置きます。Google ログインは `GOOGLE_CLIENT_ID` と
  `GOOGLE_CLIENT_SECRET` を読み、同じ Vault の `google`（本番）と `google-preview`（プレビュー）に置きます。
  Better Auth の `BETTER_AUTH_SECRET` も同じ Vault の `cloudflare-dashboard-better-auth`（本番）と
  `cloudflare-dashboard-preview-better-auth`（プレビュー）に置きます。
  `pnpm --filter @be-music/app-dashboard run secrets:preview` と `secrets:production` で値を表示せずに設定します。
- D1 のデータベース ID、Worker の名前、Service Binding の接続先は、ソースではなくデプロイの設定から読みます。
- 外部サービス（BMS Search など）への問い合わせは、オフにできます。
- 寄付、寄付サイト、Be-Music という名前とロゴは公式のインスタンスのものです。プレイヤーからのそれらへのリンクは設定で
  変えられます。

実装済みの追加設定は、`SESSION_SECRET`（アプリ・環境ごとに異なる 32 文字以上の秘密値）、`API_AUDIENCE`（API リソースの完全な URI）、`REGISTRY_API_AUDIENCE`（Accounts だけが持つ、Registry の API リソースの URI。Scoreboard とは別のリソース）、`OIDC_CLIENTS`（Accounts が持つクライアント ID とオリジンの JSON 対応表）です。`AUTH_ISSUER` はオリジンだけでなく `/api/auth` を含む完全な issuer を指定します。クライアントは公開 PKCE 方式なのでシークレットは不要です。

## 6. デプロイ

| サービス   | 今                                                                                     |
| ---------- | -------------------------------------------------------------------------------------- |
| Dashboard  | `dashboard` / `dashboard-preview`。Be-Music の紹介（`/`）と Dashboard（`/dashboard`）  |
| Accounts   | `dashboard` / `dashboard-preview` の一部。OIDC プロバイダーとその D1                   |
| Player     | `play` / `play-preview`（`packages/worker-play`。`@be-music/app-play` のビルドを配信） |
| Scoreboard | `scoreboard` / `scoreboard-preview`。ページはホストのルートに置く                      |
| Registry   | `registry` / `registry-preview`（`packages/app-registry`）                             |
| Donate     | `donate` / `donate-preview`。OIDC ログインと公開の収支データ                           |

モノレポの Worker は `cloudflare.config.ts` から `cf` でデプロイします。Donate は非公開のコンテンツリポジトリで Wrangler を使います。`.github/workflows/deploy.yml` が `main` を本番に、
`devel` をプレビューにデプロイします。どれも Be-Music の Cloudflare アカウントで動いていて、このアカウントの請求は
Be-Music の分だけです。`workers.dev` のサブドメインは `be-music.workers.dev` です。

アカウント ID と D1 のデータベース ID はリポジトリに置きません。`cloudflare.config.ts` と `db:migrate:*` スクリプトは `CLOUDFLARE_ACCOUNT_ID`、`DASHBOARD_D1_PREVIEW_ID`、`DASHBOARD_D1_PRODUCTION_ID`、`SCOREBOARD_D1_PREVIEW_ID`、`SCOREBOARD_D1_PRODUCTION_ID`、`REGISTRY_D1_PREVIEW_ID`、`REGISTRY_D1_PRODUCTION_ID` を環境変数から読みます（`scripts/cloudflare/env.ts`）。サービスを公開する場所と Worker を動かす場所も環境変数から読むので、別の運用者が自分のアカウントに Be-Music をデプロイできます。独自ドメインがなくても動かせます。`SITE_DOMAIN` は本番のドメイン（`be-music.app`）で、そのゾーンはアカウントにある必要があります。Dashboard はこのドメインで、ほかのサービスはサブドメインで動き、プレビューは `preview.<SITE_DOMAIN>` の下に置きます。独自ドメインがなければ、`WORKERS_DEV_SUBDOMAIN` にアカウントの `workers.dev` のサブドメインを入れます。各 Worker は `<Worker 名>.<サブドメイン>.workers.dev`（`dashboard`、`play`、`scoreboard`、`registry`、プレビューは `dashboard-preview` など）で動きます。このときプレビューは、各 Worker の `workers.dev` のルートで Access を有効にしない限り公開されます。`WORKER_PLACEMENT_REGION`（`aws:ap-northeast-1`）は Scoreboard と Dashboard の Worker を D1 のプライマリがあるクラウドリージョンに固定します。空にすると訪問者の近くで動きます。デプロイの workflow は、ID を同じ名前の GitHub secrets から、それ以外を同じ名前の GitHub variables から設定します。手元からデプロイするときは `.env.cloudflare.example` を git で無視される `.env.cloudflare` にコピーして値を入れます。値がないとき、デプロイとリモートのマイグレーションは `cf` がログインしているアカウントを使わずに失敗します（`SITE_DOMAIN` と `WORKERS_DEV_SUBDOMAIN` はどちらか一方で足ります。`WORKER_PLACEMENT_REGION` は省略できます）。`cf dev` と `--local` のマイグレーションは値なしで動き、公式の `be-music.app` のホストにリンクします。

`workers.dev` のホストには共通の親ドメインがないので、各サービスは自分のホスト名から推測せず、バインディングで渡された URL で互いにリンクします。Dashboard と Accounts は `PLAY_ORIGIN`、`SCOREBOARD_ORIGIN`、`OIDC_CLIENTS` を、Scoreboard は `AUTH_ISSUER`、`PLAY_ORIGIN`、`REGISTRY_ORIGIN` を、Registry は Scoreboard へのリンクに `SCOREBOARD_ORIGIN` を使います（[ADR 0055](./adr/0055-registry-scoreboard-bindings.ja.md)）。Player は 1 つのビルドをすべてのデプロイで配るので、`play` Worker が配信する各ページに `<meta name="be-music-service-origins">` 要素として URL を書き込みます（`packages/worker-play/src/service-origins.ts`）。プレビューのタイトルは、どのホストでも `PLAY_ENVIRONMENT` で付きます。ローカルの開発サーバーのページなど、この要素がないページは自分のホストから兄弟サービスを推測し、わからなければ `be-music.app` を使います。

Player は Service Worker を持つインストール可能な Web アプリです（[player-browser.ja.md](./player-browser.ja.md#プレイヤーのインストール)）。`play` Worker は Static Assets の既定にかかわらず、Service Worker（`/sw.js`）を `Cache-Control: no-cache` で、Web アプリマニフェスト（`/manifest.webmanifest`）を `application/manifest+json` で配信します（`packages/worker-play/src/pwa-assets.ts`）。ビルドにないパスは、ページを指すものならプレイヤーのページを、ファイルを指すものなら 404 を返します（`packages/worker-play/src/static-files.ts`）。そのため、ブラウザーや Service Worker が、以前のデプロイのスクリプトとして HTML を保存することはありません。Web フォント（`/assets/*.woff2`）は、Worker を実行せずに Static Assets から直接配信します（`packages/worker-play/cloudflare.config.ts` の `runWorkerFirst`）。初回アクセスで 200 個以上のフォントをキャッシュしますが、Worker へのリクエストが課金対象なのに対し、静的アセットへのリクエストは無料だからです。ほかのファイルはすべて Worker を通り、スクリプトやページに必要なクロスオリジン分離のヘッダーが付きます。Service Worker は Worker 自身のルート（`/api/*`、`/__url-load-proxy`）を一切キャッシュしないので、サインイン、プレイヤー設定、Scoreboard API は常に Worker に届きます。R2 の ffmpeg core は、transcode が一度読み込んだあとは Service Worker が保持します。R2 の既定の SoundFont も、`.bmd` 譜面が一度読み込んだあとは同じく保持します。

`play` Worker はすべてのレスポンスに `Cross-Origin-Opener-Policy: same-origin` と `Cross-Origin-Embedder-Policy: credentialless` を付けます（`packages/worker-play/src/cross-origin-isolation.ts`。開発サーバーも同じヘッダーを送ります）。これで player は cross-origin isolated になります。isolated なページでは、ブラウザーが `performance.now()` と入力イベントの時刻を粗くする度合いが小さくなり（Chromium では 100 µs ではなく 5 µs）、キー入力をより細かく判定してリプレイに記録できます。BGA の transcode も `SharedArrayBuffer` を使えます。`require-corp` ではなく `credentialless` にしているのは、`Cross-Origin-Resource-Policy` を送らないクロスオリジンのリソース（各プロバイダーの CDN にあるアバター）を、Cookie なしで読み込めるようにするためです。サインインはページ全体の遷移なので、`same-origin` の opener 分離の影響を受けません。`credentialless` に対応しないブラウザー（Safari）はこのヘッダーを無視し、これまでどおり isolated でないまま動きます。

Registry のデプロイ、ロールバック、インシデント対応の手順は [Registry の運用](./registry-operations.ja.md)にあります。

## 7. 監視

Dashboard、Play、Scoreboard、Registry の各 Worker は、ログを Workers Logs に残し、エラーを [Workers Issues](https://developers.cloudflare.com/workers/observability/issues/) にまとめます（各 `cloudflare.config.ts` の `observability`）。ブラウザー側のエラーは集めておらず、各ホストが応答しているかを外から確かめる仕組みもありません。本番の 4 つの Worker で Issue が出ると、Cloudflare から運営者にメールが届きます（7.2）。

### 7.1 Issue になるもの

Workers Issues は、捕捉されなかった例外、失敗した実行、`5xx` の応答、error レベルのログを障害とみなします。`Error` やスタックトレースを含むログも、レベルに関係なく障害とみなします。そのため、コードでは次の 3 通りに分けてログを書きます。

| 起きたこと                                                                      | ログの書き方                                                                     |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| こちら側の障害。代わりの表示に切り替えて応答できた場合も含む                    | `console.error` に `loggableError(error)` を渡す。スタックと原因のエラーが残る   |
| 想定内で、時間がたてば直る失敗。Accounts が応答しない、ジョブを再試行する、など | `console.warn` に `errorReason(error)` を 1 行の文字列で渡す。Issue にはならない |
| リクエストの拒否。アップロードの内容が正しくない、サインインしていない、など    | ログに書かない。`4xx` の応答で伝わる                                             |

どちらの関数も `@be-music/service-auth-client/error-log` にあります。失敗したクエリのパラメータにはセッショントークンやメールアドレスが入りうるので、この 2 つの関数はパラメータを除きます。トークン、シークレット、メールアドレス、リクエストの本文、利用者が入力した URL はログに書かないでください。

スタックトレースは元の TypeScript の行を指します。observability が有効なので、ビルドは各 Worker のバンドルの隣にソースマップを書き出し、`cf deploy` が Worker と一緒にアップロードします。公開するアセットには入りません。`vite.config.ts` に `build.sourcemap` を設定すると、ブラウザー向けのファイルにもソースマップができるので、設定しないでください。

### 7.2 見る場所

- Cloudflare のダッシュボードで Workers & Pages から Worker を開き、**Issues** を選びます。Issue には、スタックトレース、前後のリクエストとログ、発生した Worker のバージョンが表示されます。発生ごとの詳細は 7 日間残ります。
- 端末では、`cf o11y issues list` でアカウントの Issue を一覧できます。パッケージのフォルダの外で、`CLOUDFLARE_ACCOUNT_ID` を設定して実行します。
- 名前が `-preview` で終わる Worker はプレビューです。プレビューの Issue はメールで通知されません。急ぎませんが、リリースの前に確認してください。
- メールが届くのは、本番の Worker で Issue が初めて出たときと、1 日以上止まっていた Issue がまた起きたときです。Worker ごとに 2 つの自動化があり、どれも通知ポリシー `Workers Issues (production)` を使います。設定はこのリポジトリではなく Cloudflare のアカウントにあり、`cf o11y issues automations list` と `cf alerting policies list` で確認できます。本番の Worker を増やしたら、その Worker にも 2 つ作ってください。

### 7.3 Issue が出たとき

1. どの Worker で、いつから、どのくらいの頻度で起きているかを確認します。デプロイの直後から起きているなら、Issue にあるバージョンを `.github/workflows/deploy.yml` の最後の実行と照らし合わせます。
2. 利用者と同じようにサービスを開きます。サインイン、プレイ、スコアの送信ができず、原因がデプロイなら、先にロールバックし、そのあとで原因を調べます。Registry のロールバックは [Registry の運用](./registry-operations.ja.md)の 3 章、インシデント対応は 6 章にあります。ほかの Worker も、`registry` の代わりにその Worker の名前を指定すれば、同じコマンドでロールバックできます。
3. スタックトレースから該当の行を探し、ローカルかプレビューで再現します。修正は `devel` へのプルリクエストにします。
4. 修正が本番に出たら、Issue を **Resolved** にします。同じ障害がまた起きると、Issue は Active に戻ります。**Ignored** にするのは、下の表にあるものか、無害な理由を説明できるものだけにします。Ignored の Issue は、何度起きても Active に戻りません。

想定内の Issue もあります。ログと違い、`5xx` の応答は Issue の対象から外せません。

| Issue の内容                                 | 意味                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `503` `intake-paused`                        | Registry の受け付けを停止している（[Registry の運用](./registry-operations.ja.md)の 4 章）                   |
| `503` `accounts-unavailable`                 | Accounts が応答しなかった。短時間に数件なら自然に直る。続くときは `dashboard` Worker を確認する              |
| `503` `sync-paused`                          | `play` Worker で設定の同期を止めている                                                                       |
| `/__url-load-proxy` の `502`                 | プレイヤーが読み込もうとした URL の配信元が応答しなかった                                                    |
| "There is no container instance"（Registry） | デプロイのあとで Container が起動中か入れ替え中。ジョブは再試行される。失敗が続くときは同じ文書の 6.1 を見る |

## 8. 通知

Registry と Scoreboard は、利用者に関わる出来事を通知します。通知はすべて、そのサービスのヘッダーにあるベルから見られ、90 日間残ります。ベルを押すと、最新の通知がその場に開いて既読になります。一覧をスクロールすると、以前の通知を続けて読み込みます。ベルからは Push 通知の設定ページにも移動できます。このページにあるのは設定だけです。ブラウザへの Push を有効にすると、ページを閉じていても届きます。通知はサービスごとに持ち（[ADR 0080](./adr/0080-notifications-per-service.ja.md)）、共通のコードは `@be-music/service-notifications` にあります。何を通知するかは、[Registry 仕様](./registry-spec.ja.md#38-通知)と [Scoreboard](./scoreboard.ja.md#92-通知) にまとめています。

- **Push の有効化**: Push 通知の設定ページで、サービスとブラウザごとに 1 回行います。ブラウザが許可を求めるのは 1 回だけなので、先に何が届くかと止め方を説明し、利用者が進んだところで許可を求めます。有効にしたあとは見本の通知を表示でき、端末側で通知が止められていないかを確かめられます。ブラウザでブロックされているときは、解除の手順を案内します。ベルの一覧にも Push の案内を出します。「今はしない」を選ぶか、ブラウザの許可を求める画面で回答すると、案内は出なくなります。1 つのアカウントで Push を受け取れるブラウザは、サービスごとに 10 個までです。iPhone と iPad の Safari では、サイトをホーム画面に追加し、そこから開いたときだけ有効にできます。
- **種類の選択**: Push で受け取る種類を選べます。設定は、そのアカウントのすべてのブラウザに適用されます。変わるのは Push だけで、ベルの一覧にはすべての種類が並びます。
- **配信**: Cron Trigger が、送る時刻になったものを Push します。間隔は、Registry が 1 分、Scoreboard が 5 分です。それまでに読まれた通知は Push せず、その後の出来事は新しい通知にします。Push をクリックすると、その通知だけが既読になります。どのブラウザにも届かなかったときは、あと 2 回まで送り直します。1 日以上遅れた Push は送りません。
- **ログアウト**: サービスからログアウトすると、そのブラウザへの Push は止まります。セッションの期限が切れただけのときや、別のサービスでログアウトしたときは止まりません。同じブラウザで別のアカウントが Push を有効にすると、それ以降はそのアカウントの通知が届きます。

Push の署名には、Worker シークレットの `VAPID_KEY`（P-256 の秘密鍵）を使います。鍵はサービスと環境ごとに分けてください。鍵がなくてもベルはふだんどおり使え、設定ページには Push を利用できないと表示されます。次のコマンドは、鍵を作ってそのまま保存します（Registry のプレビューの例）。値は画面にもシェルの履歴にも残りません。

```bash
pnpm --filter @be-music/app-registry exec cf workers secrets update VAPID_KEY --worker registry-preview --type secret_text --text "$(node packages/service-notifications/scripts/generate-key.ts)"
```

鍵を替えると、以前の鍵で作った購読はすべて無効になり、利用者は Push を有効にし直す必要があります。替えるのは、鍵が漏れたときだけにしてください。

## データの管理先

公開プロフィールとアバターの正本は Accounts に置き、編集もそこで行います。Scoreboard はランキング用のコピー、プレイヤー ID の対応、スコアを保持します。同期と移行順は [ADR 0009](./adr/0009-accounts-profiles.ja.md) を参照してください。

| Worker                              | D1            | R2                                                                                                                                                                                    |
| ----------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scoreboard` / `scoreboard-preview` | Worker と同名 | Worker と同名：リプレイ、譜面構造データ、共有カード                                                                                                                                   |
| `play` / `play-preview`             | なし          | Worker と同名：FFmpeg core、既定の SoundFont（`soundfont/`）                                                                                                                          |
| `registry` / `registry-preview`     | Worker と同名 | `registry-staging` / `registry-staging-preview`：scan 前のアップロード。`registry-artifacts` / `registry-artifacts-preview`：draft とリリースの blob、変換結果、Bemuse 向けの書き出し |
| `dashboard` / `dashboard-preview`   | Worker と同名 | `accounts` / `accounts-preview`：アバター                                                                                                                                             |
| `donate` / `donate-preview`         | なし          | なし。収支データはリポジトリで管理                                                                                                                                                    |

公開の静的アセットは `assets` バケットを `assets.be-music.app` で配信します。FFmpeg の core は、インストールされているバージョンがバケットにないときに、デプロイのワークフローが `play` または `play-preview` へアップロードします（`cf:r2:sync`）。`.bmd` 譜面用の既定の SoundFont は、バケットに現行のものがないときに、デプロイのワークフローがビルドして同じバケットへアップロードします（`cf:r2:sync:soundfont`、[ADR 0057](./adr/0057-bmd-synthesis.ja.md)）。ワークフローの API トークンには、このバケットへの書き込み権限が必要です。手でアップロードするには、FFmpeg core の `cf:r2:push` と同じように `pnpm --filter @be-music/app-play run cf:r2:push:soundfont`（プレビューは `:preview`）を実行します。
