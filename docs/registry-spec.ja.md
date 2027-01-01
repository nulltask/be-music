[English version](./registry-spec.md)

# Be-Music Registry 実装仕様

> ステータス: 草案（0.0-draft.4、2026-12-10）。`packages/registry-schema`、`packages/app-registry`、プレイヤーに実装済みで、プレビューと本番にデプロイしています。[Registry の運用](./registry-operations.ja.md)を参照してください。本番（`registry.be-music.app`、公開ファイルの配信は `usercontent.be-music.app`）は 2026-12-29 に、受け付けを停止した状態で公開しました。利用規約とプライバシーポリシーの確認が済むまで、アップロードを受け付けないためです（§10.1）。BMS Release Manifest Specification 0.0.0 と BMS Library Catalog 0.0.0 は本書で新しく定める仕様で、既存の BMS 標準ではありません。バージョン 0 は安定版ではありません。`/v0` の API、マニフェスト、カタログ（`schemaVersion` 0.x）は、バージョン 1 になるまで互換性のない変更が入ることがあります。

- 対象: コーディングエージェント、Be-Music の開発者
- 規範語: MUST = 必須、SHOULD = 原則必須（例外は理由を記録）、MAY = 任意
- 用語: [用語集](./glossary.ja.md) に従う。楽曲（音楽作品）は Track、遊べる譜面は Chart。`song` はBemuse等の外部仕様の名前（`songs[]`、`bemuse-song.json`）にだけ使う。IR は `@be-music/chart-source` の中間表現を指し、インターネットランキングは Scoreboard と呼ぶ

## 0. コーディングエージェントへの指示

既存リポジトリの構成、認証、BMSパーサ、アセット解決、プレイヤー、FFmpeg処理、Scoreboardの譜面識別（Be-Music Fingerprint）、UIコンポーネント、Cloudflare設定を最初に調査すること。既存実装を優先して再利用し、無関係なリファクタリングやフレームワーク変更を行わないこと。以下のパッケージ名・上限値は初期設計であり、既存の命名規則（[AGENTS.md](../AGENTS.md)）に合わせて調整してよい。変更点はADRに記録する。ドメインとサービス境界は §0.1 と [サービスと環境](./services.ja.md) に従う。

MUST: 実装、DBマイグレーション、JSON Schema、テスト、Cloudflareデプロイ設定、運用手順を同一の変更セットで整備する。実際のBemuseで互換性を検証するまでは「完全互換」と表示しない。未対応形式や失敗を黙って無視しない。既存のライセンスを確認し、外部実装の無断コピーはしない。

### 0.1 既存リポジトリの前提

本書はリポジトリ `be-music`（`devel`、2026-12-07時点）の次の事実を前提とする。衝突する場合は既存の方針を優先し、変える場合はADRを書く。

| 領域               | 既存の方針・実装                                                                                                                                                                                                                    | 本書での扱い                                                                                                                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ホスト             | Dashboard と Accounts は apex の `be-music.app`（[ADR 0039](./adr/0039-accounts-in-dashboard.ja.md)）。Registry は `registry.be-music.app`、preview は `registry.preview.be-music.app`（[サービスと環境](./services.ja.md) §1・§2） | 作者画面・API・カタログは Registry が持つ。Dashboard は Registry の要約（glance）を表示し、詳細は Registry へリンクする                                                                                                                                                                               |
| ユーザー素材       | `be-music.app` のサブドメインではなく別の登録ドメインから配信する。設定は `USER_CONTENT_ORIGIN`（[サービスと環境](./services.ja.md) §4・§5）                                                                                        | サブドメイン `usercontent.be-music.app`（preview は `usercontent.preview.be-music.app`）に変える。条件は §10。services.md §4 は [ADR 0048](./adr/0048-user-content-subdomain.ja.md) で改める。Delivery Worker は `USER_CONTENT_ORIGIN` で動き、本書のURL例は `https://{USER_CONTENT_ORIGIN}/…` と書く |
| 認証               | Accounts（Dashboard Worker内）がOIDC issuer。各サービスは `@be-music/service-auth-client` でOIDCクライアントになる                                                                                                                  | Registry を `SERVICE_NAMES`（`scripts/cloudflare/env.ts`）と `OIDC_CLIENTS` に加える。アカウントはOIDCの `sub` で参照する                                                                                                                                                                             |
| 公開プロフィール   | handle・表示名・avatar の正本は Accounts（[ADR 0009](./adr/0009-accounts-profiles.ja.md)）                                                                                                                                          | アーティストはその射影。§3.4                                                                                                                                                                                                                                                                          |
| 譜面の識別         | Scoreboard・コース・replay のキーは chart fingerprint（`bmfp0:…`、[Be-Music Fingerprint 仕様](./fingerprint-spec.ja.md)）。SHA-256/MD5 はファイルの別名（`confirmedChartFile`）                                                     | manifest と resolve API に chart fingerprint を加える。§4.2                                                                                                                                                                                                                                           |
| 楽曲のまとまり     | Scoreboard の `chartset` は BMS Search の作品ID で譜面をまとめる                                                                                                                                                                    | Track の候補提示に使う。Track と chartset は自動統合しない。§5.2                                                                                                                                                                                                                                      |
| 環境・デプロイ     | production（`main`）と preview（`devel`）の2環境。preview は Cloudflare Access の後ろ。設定は `cloudflare.config.ts` と `cf deploy`、D1 は drizzle と `scripts/cloudflare/d1-migrate.ts`                                            | dev/staging/prod ではなくこの2環境に合わせる。§9.1                                                                                                                                                                                                                                                    |
| API                | Scoreboard は Hono、valibot、`@valibot/to-json-schema`、Scalar、生成した `openapi.json`                                                                                                                                             | 同じ構成を使う。§7                                                                                                                                                                                                                                                                                    |
| Web UI             | Lit と htmx。サーバページは `@be-music/service-web-theme/server`（[AGENTS.md](../AGENTS.md) Web UI Rules）                                                                                                                          | 作者画面もこれに従う。§3.1                                                                                                                                                                                                                                                                            |
| Bemuse             | Player（`@be-music/app-play`）は `index.json`、`assets/metadata.json`、`.bemuse` チャンクを読み、Cache Storage に保持する（[Bemuse 実装仕様](./bemuse-spec.ja.md)）                                                                 | Importer は既存実装を拡張する。§6                                                                                                                                                                                                                                                                     |
| 外部URLの取得      | Player は `/__url-load-proxy`（`packages/worker-play/src/url-load-proxy.ts`）で CORS 非対応の Bemuse サーバ、`?music=`、難易度表を取得する                                                                                          | Registry は代理取得しない。Player の既存プロキシは変えない。§3.5・§6.4                                                                                                                                                                                                                                |
| 外部ソースの保存   | Bemuse サーバURL と難易度表URL は Options の設定ドキュメントにあり、アカウントで同期する（`packages/worker-play/src/player-settings.ts`）                                                                                           | 外部カタログURLも同じ設定ドキュメントに置く。Registry に別テーブルを作らない                                                                                                                                                                                                                          |
| ラウドネス         | Player は自前の BS.1770 メーターで AUTO play のミックスを測る（[ADR 0045](./adr/0045-own-loudness-meter.ja.md)、[音量の正規化](./loudness-normalization.ja.md)）。ブラウザ専用                                                      | §5.3                                                                                                                                                                                                                                                                                                  |
| アセット解決       | `resolveChartAsset` 等は `@be-music/player-browser` の collection 層、大文字小文字の索引は `@be-music/shared-utils`                                                                                                                 | Container と共有できる `@be-music/chart-model`（`asset-resolution.ts`）へ切り出した。§5.2                                                                                                                                                                                                             |
| フォルダのドロップ | `@be-music/player-browser` の `dropEntries` が `webkitGetAsEntry()` を再帰走査する                                                                                                                                                  | 作者画面でも再利用する。§3.2                                                                                                                                                                                                                                                                          |

## 1. 目的とスコープ

BMS作者・差分作者・許諾を得た配信者が、WebブラウザのみでBMSを登録、検証、最適化、テストプレイ、公開、更新、公開停止できるレジストリを提供する。一般ユーザーは検索、試聴、プレイ、許諾された原本のダウンロードができる。Bemuse Music Serverの読み込み・書き出しを実装し、既存BMS難易度表のMD5/SHA-256と、Scoreboardのchart fingerprintで譜面を解決できるようにする。譜面を参照するコース・段位認定・難易度表も登録・公開できる（§3.7）。

### 1.1 非目標

- ユーザー向けCLI、ネイティブアプリ、ローカルFFmpeg、手動ZIP解凍、手動ファイルホスティングを要求しない。
- BMS譜面エディタ、Scoreboardそのものの再実装、IPFSノード運用、任意URLのサーバ側自動クロールはv0の必須要件ではない。
- Editor（`edit.be-music.app`）からの直接公開はv0の対象外とする。v0のAPI・データモデルはこれを後から追加できる形にする。
- すべてのBMS方言をBemuseで再現することは目標ではない。配信互換とゲーム判定互換を区別する。
- DRMは実装しない。ブラウザで再生可能な素材の保存を完全に防ぐことはできない。

### 1.2 採用する方針

1. ネイティブマニフェストを正式な配信仕様とし、Bemuse互換ビューを派生生成する。
2. オリジナル譜面のバイト列を変更しない。BMSハッシュと配信用アセットのハッシュを別管理する。
3. 配信先はCloudflareのみ。Workersは制御系、R2はデータ、D1はメタデータ、Workflowsは長時間処理の調停、ContainersはネイティブFFmpeg等の重い処理を担当する。
4. アップロード後の処理はサーバ側で完了させる。ブラウザ内FFmpegはプレビュー等の任意の最適化とし、必須にしない。
5. 原本・派生物・公開権限・譜面の同一性を分離する。
6. 作者画面・API・カタログは Registry（`registry.be-music.app`）、ユーザー素材の配信は `USER_CONTENT_ORIGIN` に分ける。アカウントとプロフィールは Accounts を正本とする。

## 2. アーキテクチャ

```mermaid
flowchart TD
  U[作者ブラウザ] --> UI[Registry 作者画面]
  UI --> API[Registry Worker / API]
  UI -->|認証済み分割アップロード| UP[Upload Worker]
  UP --> Q[(R2 staging)]
  API --> DB[(D1)]
  API --> W[Cloudflare Workflows]
  Q -->|アップロードされたファイル| W
  W --> DO[変換用のDurable Object]
  DO <-->|ファイルのバイト列、ネットワークなし| C[Cloudflare Containers / native FFmpeg]
  W -->|検証済み成果物| B[(R2 private blobs)]
  DO <-->|動画・SoundFont・プレビュー| B
  W --> API
  API -->|公開ポインタ切替| DB
  P[Be-Music Play] --> API
  P --> CDN[Delivery Worker]
  BM[Bemuse Player] --> COMP[Bemuse catalog / manifest]
  COMP --> CDN
  CDN --> DB
  CDN --> B
  API --> COMP
```

| コンポーネント                      | 責務                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| be-music.app（Dashboard・Accounts） | 既存。サインイン、OIDC issuer、公開プロフィールとavatarの正本。DashboardはRegistryの要約（glance）を表示する                           |
| registry.be-music.app               | 作者画面、管理者画面、公開ページ、API、検索、ハッシュ解決、カタログ、スキーマ配布                                                      |
| `USER_CONTENT_ORIGIN`               | Delivery Worker、公開リリースのファイル配信（R2は非公開）。`usercontent.be-music.app`（preview は `usercontent.preview.be-music.app`） |
| play.be-music.app                   | 既存のBe-Music Play。native/Bemuse importer                                                                                            |
| D1                                  | 権限、リリース、ジョブ、ファイル参照、公開ポインタ、検索索引                                                                           |
| R2 staging                          | 未検証アップロード、ジョブ中間物。非公開                                                                                               |
| R2 blobs                            | SHA-256をキーとする検証済みオブジェクト。非公開                                                                                        |
| Workflows                           | 再試行・状態復旧可能なジョブ調停。バイナリを状態に入れない                                                                             |
| Containers                          | 素材の変換（音声、画像、動画、SoundFont、生成するプレビュー）。ジョブ間で共有し、変換ごとに専用のディレクトリで作業する                |
| Queues                              | 任意。カタログ再生成、GC、通知等のイベント処理。v0の主ジョブ調停はWorkflowsに一本化                                                    |

v0のUpload WorkerとDelivery Workerは、独立したWorkerではない。Registry Workerのアップロード用のルートと、`USER_CONTENT_ORIGIN` 上の配信用のルートを指す。

Cloudflare Workersのメモリ上限は128 MB。大きなファイルを `arrayBuffer()` / `formData()` で丸ごと保持しない。HTTPリクエストサイズはゾーン契約に依存するため、アプリ側で16 MiB単位のアップロードを標準化する。Containersはネットワークに接続せず、ファイルはDurable Objectが渡す。大きいファイルはストリームで渡す。Workflowステップの実行制限を前提に、長い変換を単一HTTPリクエストや単一ステップで待ち続けない。

[サービスと環境](./services.ja.md) §4 は「公開ファイルは public bucket、private と unlisted は署名URL」と書いていた。本書は停止の即時性と参照検査のため、公開ファイルも非公開R2から Delivery Worker 経由で配信する。この変更は [ADR 0048](./adr/0048-user-content-subdomain.ja.md) に記録し、services.md §4 も合わせた。

Containersは有料リソースの利用を前提とする。実装時に対象アカウントの利用可能性、上限、課金を検証する。利用できない場合にWorkersへ無理にFFmpegを移植しない。ブラウザ前処理版への変更は別ADRとする。

## 3. ブラウザUX

### 3.1 画面一覧

| 画面         | 機能                                                                     |
| ------------ | ------------------------------------------------------------------------ |
| 楽曲一覧     | 下書き、処理中、公開中、停止、失敗の一覧・検索                           |
| 新規登録     | ZIP / フォルダ選択 / ドラッグ&ドロップ。既存楽曲への追加も可能           |
| アップロード | 進捗、再試行、中断、再開、容量と制限表示                                 |
| 解析結果     | 譜面一覧、BPM、モード、文字コード、欠落素材、警告、楽曲グループ分割      |
| メタデータ   | タイトル、作者、ジャンル、タグ、クレジット、イベント、配布元、許諾       |
| 配信設定     | 原本DL可否、native/Bemuse公開可否、プレビュー、BGA、変換設定             |
| テストプレイ | 既存プレイヤーで全譜面をプレビュー。Bemuse互換の可否と理由を表示         |
| 公開確認     | 公開範囲、容量、許諾、変更差分、確認操作                                 |
| 公開後       | プレイURL、Bemuse URL、マニフェストURL、MD5/SHA-256、更新・停止          |
| 管理者       | 通報、審査、停止、再処理、監査、容量・ジョブ制限                         |
| コース       | 段位認定・コースの作成、譜面の検索と並べ替え、制約・トロフィー、書き出し |
| 難易度表     | 難易度表の作成、レベルごとの譜面の追加、共同編集、公開履歴               |

画面は Registry のサーバページとして Lit と htmx で作り、`@be-music/service-web-theme/server` で描画する（[AGENTS.md](../AGENTS.md) Web UI Rules）。テストプレイは `@be-music/player-ui` のプレイヤーコンポーネントを使う。Dashboard（`be-music.app`）は各サービスの要約（glance）を一覧する場所とする。Registry については、サインイン中のアカウントの要約（処理中の下書き、失敗したジョブ、公開中の件数、未対応の通報、更新のある購読）を表示し、Registry の該当画面へリンクする。要約は Registry が `GET /v0/me/summary` で返す。Registry が応答しないときも Dashboard は表示を続ける。登録・編集の操作は Dashboard に置かない。

```mermaid
flowchart LR
  A[ログイン] --> B[ZIPまたはフォルダ]
  B --> C[分割アップロード]
  C --> K[登録内容を入力]
  K --> D[サーバーで解析]
  D --> F[配信データ生成]
  F --> H[公開範囲を反映]
  H --> I[公開範囲に応じて URL を共有]
  I --> J[更新・停止]
  D -->|修正必要| E[修正して再登録]
  E --> K
  F -->|失敗| E
```

アップロード中またはアップロード後に、楽曲情報・権利・公開範囲・公開 Package への収録許可を一つのフォームで入力する。公開範囲の初期値は「公開」で、BMS のダウンロードは初期状態で許可する。「この公開範囲で登録」を押すと、Registry が解析と配信準備を行い、選んだ公開範囲を反映する。

- ヘッダーの「探す」では公開作品やクリエイターを検索できる。「管理する」では、選択中のアーティストまたはチームの作品を下書きも含めて管理し、プロフィールやチームの設定を変更できる。「公開ページを見る」で、選択中のクリエイターのページが開く。
- トップページ（`/`）は、訪れた人が作品と出会う場所で、誰が見ても同じ内容になる。最初に、公開されているすべての一覧をまとめて検索するボックスと、楽曲・パッケージ・コース・難易度表・アーティストの登録数を置く。登録数はそれぞれの一覧へのリンクを兼ねる。その下に新着の楽曲とパッケージを、隣に新しいアーティストと新着の難易度表・コースを、各一覧と同じ行の形で並べる。最後に Registry の簡単な説明と、公開の操作を行う Studio へのリンクを置く。検索（`/search?q=`）では、一覧ごとに一致したものの先頭を表示し、各一覧のすべての検索結果へリンクする。
- 「管理する」（Studio）は概要ページ（`/studio`）から始まる。ここで扱うのは公開作品全体ではなく、選択中のクリエイターの作品である。最初にクリエイターを示し、楽曲・パッケージ・コース・難易度表ごとに、件数、公開済みと作業中の内訳、一覧へのリンク、新規作成のボタンを置く。続けて要修正や失敗で止まった登録を、その下に最近の登録と、最近のパッケージ・コース・難易度表を並べる。最後に、プロフィールまたはチームのメンバー、所属チーム、公開ページへのリンクを置く。チームの作品は、メンバーが役割に応じて共同で管理する。
- 「楽曲の管理」では 1 曲を 1 行で示す。行には最新のリビジョンとその公開範囲、作業中の更新へのリンクを表示する。新規の登録は、完了するまで独立した行になる。過去のリビジョンは、最新のリビジョンの登録ページから開ける。
- 楽曲・パッケージ・コース・難易度表の一覧や詳細、編集画面で「探す」と「管理する」を切り替えると、同じ種類の一覧が開く。一覧と検索結果は作成日の新しい順に並ぶ。
- 「管理する」の「新規作成」で、楽曲・パッケージ・コース・難易度表のいずれかを選ぶ。そのページに作成ダイアログがあればその場で開き、なければ対応する管理画面に移って開く。
- 「楽曲」を選び、BMS ファイルをアップロードする。アップロードダイアログにはドロップゾーンを広く取る。解析が譜面からタイトル・アーティスト・ジャンルを読み取ると、下書きのページはそれらを入れた登録内容をダイアログで開く。ダイアログ右下のボタンで送信する。Package の編集画面や楽曲の差分受付からアップロードする場合も、`POST /v0/registrations` で登録を開始する。アップロードは利用規約（`/terms`）への同意を伴い、用途の許諾は登録フォームの送信時に記録する。Package・コース・難易度表は、作成ダイアログを送信すると編集画面に進む。
- 登録フォームのチェックボックスで、ほかのクリエイターが管理する公開 Package への収録を許可できる。Package の編集画面からアップロードした場合は、その Package に収録される。公開時に収録可能なリリースを Package の下書きに追加する。Package の編集画面は収録曲から始まり、追加方法ごとにダイアログを開く。登録済みのリリースは、自分のものから選ぶか、曲名やアーティスト名で検索して追加する。もう一方は新しい楽曲のアップロードである。Package の公開範囲では収録できない自分のリリースも一覧に残し、理由を添えて選べないようにする。続けて基本情報、公開、取り下げの順に並べる。プレビューはダイアログを開いたときに読み込む。公開済みの Package の公開範囲は公開の欄で変更し、すぐに反映する。
- 最後のファイルが届くと、フォームの送信を待たずに、ブラウザがファイル一覧を確定して解析を予約する。アップロード中に送信したフォームは設定と権利宣言だけを保存し、ファイル一覧はアップロードの完了時に確定する。すべてのファイルが届いた後に送信したフォームは、保存と確定を一つのトランザクションで行う。フォームが届かなかったとき（通信が切れた、サーバーがエラーを返した）は、入力した内容を残したまま、送信できなかったことをページに表示する。そのまま送信し直せる。解析の待機中や実行中に送信したフォームは generation を進めずに保存する。解析はファイルだけを読むからで、解析中に保存した設定は解析の完了時にも保たれる。下書きのページは解析が終わるまで登録内容を出さず、解析中は自動で表示を更新する。タイトル・アーティスト・ジャンルの空欄は譜面に共通する情報で補い、登録内容もその値から始まる。たとえば `Song [NORMAL]` と `Song [HYPER]` なら、曲名は `Song` になる。
- 解析が成功し、権利がブラウザでのプレイを許可していれば、Registry が配信準備を進める。受付停止中や同じクリエイターの別の準備が実行中なら待機し、処理枠が空いた後の定期実行で開始する。準備済みの下書きで曲の情報か権利を変えて保存すると、もう一度準備する。公開範囲や Package への収録許可だけの変更では準備をやり直さない。
- アーティスト本人かチームのオーナー・管理者がフォームを送信すると、配信準備が終わり次第、選んだ公開範囲が適用される。Registry はリリースの作成時にも送信者の公開権限を確かめる。チームの編集者が送信した場合は配信準備まで進み、オーナーか管理者が登録内容を送信し直すと公開範囲が適用される。準備をやり直さなくてよい下書きは、その場で公開する。下書きのページに別の公開ボタンはない。
- 下書きのページは各工程とジョブの進捗を表示する。譜面一覧にはタイトル、キー数、BPM、ノート数、長さ、MD5、Scoreboard の譜面ページへのリンクを表示する。
- 登録は、状態によらずアーカイブできる。「楽曲の管理」の一覧か、登録のページから操作する。アーカイブした登録は、この一覧、Package の編集画面にある進行中の下書き、Dashboard の集計に表示しない。状態・ファイル・ジョブ・リリースは変わらず、ファイルの保持期間（§9.3）もそのまま進み、公開中のリリースの配信も続く。アーカイブの直後は一覧から取り消せる。あとからでも「アーカイブした登録」（`/studio/archived`）で元に戻せる。チームの登録のアーカイブはメンバー全員に共通で、下書きを編集できる人がアーカイブと復元を行える。元に戻せない「取り下げ」と、未公開の下書きの「削除」とは別の操作とする。

### 3.2 入力方法と再開

- ZIP（必須）とフォルダ選択（必須、ブラウザ対応時）、ファイル複数選択をサポートする。RAR/7z/LZHは将来対応。未対応アーカイブをブラウザで明示する。
- フォルダ選択は `webkitdirectory` と `File.webkitRelativePath` をfeature detectする。ドロップは `webkitGetAsEntry()` を使い、`readEntries()` が空になるまで再帰走査する（`@be-music/player-browser` の `dropEntries` を再利用する。共有のため必要ならブラウザ用の共有モジュールへ移す）。相対パスを保持して個別アップロード（§5.1）。File System Access APIを必須にしない。通常のZIP入力を常に残す。
- ブラウザにはアップロードの状態を保存しない。再訪時は作者が同じファイルを選び直す。ページは、Registryが持っているアップロードと照合し、不足部分だけを送る。
- Registry がすでに持っているファイルは送らない。ブラウザがハッシュを計算して申告し（§5.1）、送信を省いたファイル数とバイト数を状態表示に出す。1 KiB 未満のファイルと、途中まで送ったファイルは申告しない。
- Chrome/Edge、Safari、Firefoxの最新安定版デスクトップを対象とする。iOS/AndroidはZIPアップロードを最低限の目標とし、フォルダ選択の非対応を明示する。試験済みバージョンを記録する。
- アップロードは 10 分のセッションより長く続けられる（[サービスと環境](./services.ja.md) §3）。401 で拒まれたリクエストは、隠しフレームで Accounts を通して画面を出さずにログインし直し、`/session-renewed` に戻ってから送り直す。このページだけがフレームに入れられる（Registry からのみ）。ログインし直せなかったときはアップロードを一時停止し、別のタブでログインし直すよう案内したうえで、送信済みのパートから再開する。
- 作者向けページのフォームも、セッションが切れても使える。送信の前に、クライアントのスクリプトが `/api/auth/get-session` でセッションの終わる時刻を確かめる。1 分以内に切れるセッションは、同じ隠しフレームで先にログインし直し、セッションが有効になってから送信する。ログインし直せなかったときは、入力した内容をそのまま残し、別のタブでログインし直してからもう一度送信するよう案内する。ページの遷移は、自動でログインし直すのでこの仕組みを必要としない。
- アップロードは、同じタブで Registry のページを移っても続く。クライアントのスクリプトがあるとき、Registry のページ間のリンクと検索は、サーバーが描画したページを取得し、その body を表示中のページに差し替える。戻る・進むも htmx の履歴で同じように復元するので、スクリプトとアップロードは残る。動いているアップロードは右下のパネル（ドック）に移り、進捗、一時停止と再開、元のページへのリンクを表示したまま続く。そのページを開くと、ページのアップロード欄に戻る。一時停止したアップロードは、これまでどおりそのページに残る。送信するフォーム、ほかのサービスやファイルへのリンク、差し替えられないページは通常どおり読み込むので、アップロードを止める前にブラウザーが確認する。ドックでアップロードが終わったときは、ファイルを確定し、再読み込みせずに、元のページを開いて登録内容を送信するよう案内する。
- すべてのファイルが届いた後は、タブやブラウザを閉じても解析が進む。登録フォームも受け付けていれば、配信準備と公開範囲の反映もサーバー側で進む。送信途中で閉じた場合は、戻って同じファイルを選び直すと、送信済みのパートから再開できる。
- ポーリングを標準とし、SSEは任意。進捗は実測した処理済み項目数に基づく。計算できないときは不定進捗を表示する。
- アップロードのバーはバイト数で進む。リクエストのボディが送られていく量を見ているので、16 MiB のパートやバンドルの途中でもバーが動く。バンドルに入るファイルは、送る前にバンドルへ読み込む。読み込んだ時点で、そのファイルのバイト数の 5 分の 1 だけバーが進む。バンドルを送り始めるまで、そのファイルは「まとめ中」と表示する。ZIP を開いている間は、ファイルを読み込んでいることを表示する。
- 実行中のジョブは、段階とその件数を `{ stage, done, total }` の形で `progress_json` に書く。段階が変わったときはすぐに書き、同じ段階の間は多くても 2 秒に 1 回書く。scan は `read`（ファイルのハッシュ計算）、`analyze` の順に進む。準備は `store`（ファイルを blob として保存）、`convert`（音声と画像）、`bundle`、`archive`（ZIP）、`bemuse`（各音声を、Ogg のバイト列を見つけるか変換したときと、チャンクに詰めたときの 2 回数える）、`video`、`soundfont`、`preview`（指定のない譜面のために作るプレビュー）、`manifest` の順に進み、することがない段階は飛ばす。ZIP、Bemuse 向けの書き出し、動画の変換、SoundFont の圧縮、プレビューの生成は同時に進め、表示はこの順に 1 つずつ切り替える。draft のページは、ジョブの段階のうち何番目かと、件数のバーを表示し、2 秒ごとにページを読み直す。htmx が新しいページを表示中のページに morph するので、進捗は動き、Be-Music Play のプレビューのように変わらない要素はそのまま残る。登録内容はジョブが終わってから開く。クライアントスクリプトがなければ、5 秒ごとにページ全体を再読み込みする。ページ上のフォーム（準備、ジョブの取り消しと再試行、登録内容、差分の受付方法、ファイルの削除、Package への収録の許可）、Package の編集画面のフォーム、楽曲ページの差分の承認と却下も同じ方法で送信し、スクリプトがなければ通常どおり送信する。別のタブで開くフォーム（試しにプレイ）と、ページを離れる削除・取り下げは、通常どおり送信する。`GET /v0/jobs/:id` は同じオブジェクトを `progress` で返す。`video` の段階は、終わった動画の本数に、変換中の各動画の進み具合（0〜1）を足して数える。このため `done` は小数になることがあり、1 本を変換している間もバーが進む。ページの件数には終わった本数を表示する。進み具合は、FFmpeg が書き出した時間（`-progress`）を元の動画の長さで割った値で、長さは変換を始める前にコンテナが読み取る。長さがわからない動画は、終わったときにだけ数える。終わったジョブの `progress` はその要約、失敗した試行の `progress` はそのエラーである。
- 対応ブラウザで追加ソフトの導入を要求しない。エラーは日本語/英語のi18nキーと機械可読コードを用意する。Lit が描画する文言はバインディング経由でローカライズする。

### 3.3 権限と公開範囲

下書きは所有者・権限を付与された編集者・管理者のみ閲覧可。テストプレイ用ファイルは認証必須、短命セッションで配信し `Cache-Control: private, no-store`。Bemuse本体でのテストプレイは公開後に行う（第三者サイトへ下書きの署名URLを渡さない）。公開範囲は `public`（検索可能）、`unlisted`（URLでアクセス、検索非掲載）、`private`（未公開）。unlistedはアクセス制御ではない。

リリース・パッケージ・コース・難易度表は、どれも `private` にでき、公開後も公開範囲を変更できる（非公開にすることも、戻すこともできる）。変更できるのは所有者として公開できる人で、各項目のページか `PUT /v0/{releases,packages,courses,tables}/:id/visibility` で変更する（それ以外の人には 404 を返す。ただし、閲覧できるパッケージ・コース・難易度表には 403）。下書きの公開範囲は次の公開まで反映されないが、この変更はすぐに反映される。パッケージ・コース・難易度表では下書きの公開範囲も同じ値になり、次の公開でも引き継がれる。このとき下書きの generation も進むため、変更前に開いた編集フォームの送信は受け付けず、公開範囲が元に戻ることはない。非公開の項目は所有者のメンバーだけが閲覧でき、検索・一覧・カタログから外れ、公開側の読み出しは 404 を返す。非公開リリースのファイルとマニフェストは作者に `Cache-Control: private, no-store` で返す。非公開のパッケージのカタログ、コースのページとエクスポート、難易度表の URL は、プレイヤーがサインインせずに読むため、誰にも返さない。取り下げ済みのリリースは変更できない（409）。リリースとパッケージの公開範囲を変えると outbox イベント（`release.visibility-changed`、`package.visibility-changed`）を発行し、収録先のカタログを作り直す。読み出しのたびに公開範囲を確認するもの（マニフェスト、ファイル、パッケージのエディション、難易度表、コースの解決）はすぐに追従し、キャッシュ済みの応答も `max-age`（60 秒）以内に切れる。非公開パッケージに収録できるのは、所有者の公開・限定公開リリースと、そのパッケージへの許諾がある他の発行主体の公開リリース。公開済みの難易度表はヘッダーに取り込んだコースをそのまま持ち続け、以後に公開する難易度表には非公開のコースを収録できない。

### 3.4 登録主体・Package・共同管理（規範）

| 用語                            | 定義                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Be-Music Account                | 認証主体。Accounts（OIDC issuer）が管理し、Registry は OIDC の `sub` で参照する。購読・プレイ履歴を所有する                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| アーティスト                    | Accountと1:1の作家名義。アカウントには不変IDのアーティストを1つだけ割り当てる（初回作成時に自動作成または冪等に遅延作成）。表示名・handle・avatar は Accounts の公開プロフィールの射影であり、Registry は編集しない（[ADR 0009](./adr/0009-accounts-profiles.ja.md)）。Accounts が handle を別のアカウントに渡したときは、その handle が残っているアーティストを、元のアカウントの現在の handle か、アーティスト自身のIDに書き換える（[ADR 0071](./adr/0071-handle-changes.ja.md)）。Registry が持つのは作家紹介文・外部リンク等の Registry 固有の項目だけ |
| チーム                          | 複数Accountが共同管理するチーム。独立した公開名義で直接BMSを登録できる。名前・スラッグ・アイコンは Registry が持つ                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Publisher                       | アーティストまたはチームの共通発行主体。Accountとは区別する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Track / Distribution / リリース | 楽曲（音楽作品） / 個別BMSの配布単位 / その不変配信版                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Package                         | GroundbreakinGやBMS Starter Packのような複数楽曲の作品集。アーティストまたはチームが管理する。BMSのファイル配布単位（Distribution）ではない。アップロードする1作品分のファイルは「BMS」と呼び、npmパッケージやBemuseのasset packageは必ずそう修飾して区別する                                                                                                                                                                                                                                                                                              |
| Subscription                    | Playerに追加した購読対象。発行権限や購入権限とは無関係                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

```mermaid
erDiagram
  ACCOUNT ||--|| ARTIST : has
  ACCOUNT ||--o{ TEAM_MEMBER : joins
  TEAM ||--o{ TEAM_MEMBER : has
  PUBLISHER ||--o{ TRACK : owns
  PUBLISHER ||--o{ DISTRIBUTION : owns
  PUBLISHER ||--o{ PACKAGE : owns
  TRACK ||--o{ DISTRIBUTION : has
  DISTRIBUTION ||--o{ RELEASE : versions
  PACKAGE ||--o{ PACKAGE_EDITION : versions
  PACKAGE_EDITION ||--o{ PACKAGE_ENTRY : contains
  RELEASE ||--o{ PACKAGE_ENTRY : referenced_by
  ACCOUNT ||--o{ SUBSCRIPTION : follows
```

Publisherはアーティストとチームの排他的な共通ID。アーティスト IDとAccountの `sub` の値が同じである必要はない。表示名・スラッグ変更でIDや購読を変更しない。譜面の `#ARTIST` / `#SUBARTIST` / credits はクレジットであり所有権やアーティストページへの自動紐付けに使わない。チーム名義で公開した曲はチームのカタログに入り、メンバー全員のアーティストカタログへは自動転載しない。本人名義での公開も許諾の範囲内で選択できる。

最初に楽曲を登録したクリエイターが、その楽曲ページで差分譜面の受付方法を選ぶ。初期値は `approval`（承認後に公開）で、`closed`（受け付けない）と `open`（自動で公開）も選べる。承認が必要な場合、クリエイターは楽曲ページから準備済みの譜面を試し、登録内容を承認するか見送る。承認は確認した世代に適用する。公開した差分は関連付けられたままになる。Registry には関連付けを外す機能がなく、必要な場合はモデレーターがそのリリースを停止する（§10.1）。

楽曲の曲名・アーティスト・ジャンルは、本体の最新リリースのものとする。名前を直した更新を公開すると、すべてのページ、検索、その楽曲のリリースを載せるすべてのカタログの表示が変わる。Package に収録した以前のリビジョンと差分譜面も含む。差分譜面が楽曲の名前を変えることはなく、リリースを停止しても以前の名前には戻らない。非公開の更新は、その楽曲に非公開でないリリースがある間は名前を変えない。更新より先に名前だけが見えることを防ぐためで、限定公開または公開に変えたときに反映する。各リリースのマニフェストには、公開したときの名前が残る。

差分譜面の登録は楽曲ページから始める。差分譜面は同じ楽曲の別 Distribution として公開し、本体の配信素材は本体の URL から取得する。差分のダウンロードに含めるのは差分の登録者がアップロードしたファイルだけとし、Bemuse Server への配信は行わない。本体の配信が停止されると、差分のマニフェストと素材も取得できなくなる。

Registryの作者画面に発行主体の切替（個人のアーティスト / 所属チーム）、メンバー招待・脱退・権限変更、Package管理を設ける。切替からチームも作れる。最後の項目がフォームをダイアログで開き、チーム画面のボタンも同じダイアログを開く。作ったチームはそのままコンテキストになり、メンバーを招待できるように設定画面を開く。チームの画面はメンバーを先頭に並べる。招待はダイアログで行い、リンクを一度だけ表示する。メンバーを外すときと脱退するときは確認を挟み、唯一のオーナーの役割変更と脱退は理由を添えて無効にする。招待リンクを開いた本人には、参加する前にチーム・招待した人・役割・期限を見せ、承諾できなくなったリンクでは理由を示す。参加するとそのチームがコンテキストになり、チームの画面を開く。誤ったリンクと別のアカウントには同じ「見つからない」という表示を返し、招待があるかどうかは明かさない。切替はフォームごとの項目ではなく、作者画面全体のコンテキストを切り替える。どの作者画面にも現在の発行主体を表示し、新しい下書き・Package・コース・難易度表はそのPublisherのもとで作成し、自分の一覧にはそのPublisherが所有するものを表示する。作者画面は公開ページと分ける。自分の一覧と登録を始めるフォームは `/studio` 以下に置き、専用のナビゲーションと発行主体の切替を持たせる。トップページと公開の一覧には公開済みのものだけを表示し、未ログインの訪問者にもログイン済みのAccountにも同じ内容を見せる。両者は互いへのリンクを持つ。選択はcookieに保存する既定値にすぎず、各操作では指定されたPublisherに対するAccountの権限をそのつど確認する。BMSのアップロード時にPublisherを確定する。チームに直接登録する場合もPackageは必須ではない。Packageには既存の公開リリースを追加でき、新規BMS登録後に追加してもよい。作品の作者がRegistryを使っていないときは、Packageの作者がそのPackageのためにBMSを登録できる。draftはPackageの所有者の下に作り、通常のアップロード、scan、権利宣言、公開を経る（登録者は権利者から受けた許諾を宣言する）。公開したリリースは、Packageが収録できるもの（非公開のリリースや、公開Packageでの限定公開のリリースを除く）であれば、Packageのdraftのエントリー末尾に加わる。同じリリースを複数Packageから参照し、ファイルを複製しない。別Publisherの公開リリースをPackageに収録する場合は、配信者が明示的に許可した収録範囲（全公開Packageまたは特定Packageへのgrant）を確認する。Packageへの追加は再ホスト・楽曲編集・公開停止権を与えない。許諾の撤回時は収録を非表示にする。

| 操作                                         | アーティスト本人 | チーム owner | チーム admin | チーム editor |
| -------------------------------------------- | ---------------- | ------------ | ------------ | ------------- |
| 所有主体のRegistry固有プロフィール・設定編集 | 可               | 可           | 可           | 不可          |
| BMS下書き作成・アップロード・テストプレイ    | 可               | 可           | 可           | 可            |
| BMS公開・更新版公開・停止                    | 可               | 可           | 可           | 不可          |
| 差分譜面の受付設定・承認・見送り             | 可               | 可           | 可           | 不可          |
| Package作成・収録編集・並べ替え              | 可               | 可           | 可           | 可            |
| Package公開・停止                            | 可               | 可           | 可           | 不可          |
| メンバー招待・editor管理                     | —                | 可           | 可           | 不可          |
| admin/ownerの変更・チーム削除                | —                | 可           | 不可         | 不可          |

最後のownerの脱退・降格は拒否。招待は期限付き・対象Account限定・本人承認。権限は全APIで現在の所属を照合し、退会・降格後は発行済み操作権を取り消す。チーム所有のBMS/Packageは登録担当者の退会で消えない。個人アーティストの所有物はチーム加入だけでは移管されない。v0は所有主体の移管を管理者審査の対象とし、自動移管しない。操作主体Account（`sub`）と発行主体Publisherを監査に保存。Package共同管理はチームの権限を利用し、個人所有Packageに直接コラボレーターを招待する機能はv0対象外。Accountsでアカウントが削除・統合された場合（guestの統合を含む）の扱いはAccountsの通知方式に合わせてADRで決める。

Package Editionは公開時の順序付きリリース参照と選択譜面を固定する。編集はdraft、新版公開は新しいEdition。Packageの購読は最新公開Editionを追従し、個々のリリースの更新は自動置換しない（作品集の再現性）。旧版の公開停止・許諾撤回は固定Editionより優先し、該当曲は利用不可表示にする。収録許可を得ていないunlisted/private曲はv0では公開Packageに追加できない。Packageの停止・削除は個々のリリースの公開権に影響しない。Packageは入れ子にしない。

### 3.5 Playerのライブラリ登録と購読（規範）

Be-Music Play（`play.be-music.app`）は、プレイヤーがRegistryから追加したものを、フォルダやBemuseサーバと並べてライブラリに出す。選曲画面は既存のものを使い、別の画面を作らない。公開者の新作を追う方法は「ライブラリに追加」だけで、Follow は別に設けない（[ADR 0065](./adr/0065-add-to-library-without-follow.ja.md)）。Registry公開ページ（`/artists/{slug}`、`/teams/{slug}`、`/packages/{slug}`、楽曲のページ `/artists/{slug}/tracks/{id}` または `/teams/{slug}/tracks/{id}`。`/tracks/{id}` からも楽曲のページに移動する）とPlayer内検索に「ライブラリに追加」ボタンを設置。Registryは公開中のものを `/artists`、`/tracks`、`/packages`、`/courses`、`/difficulty-tables` で一覧・検索できるようにする。`/courses` と `/difficulty-tables` は、各コースのページ（`/courses/{slug}`）と各表の閲覧用ページ（`/difficulty-tables/{slug}`）へリンクする。これらのページは、ステージまたはレベルごとの譜面を一覧し、Registryがホストしている譜面には楽曲のページとそのリリースを開くBe-Music Playへのリンクを付け、コースや表をBe-Music Playに追加するボタンを置く。slugの代わりにコースや表のIDを指定しても同じページに移動する。プレイヤーに追加する表のURLは `/tables/{slug}/` のままである（§3.7）。`/artists` はアーティストと並べてチームも一覧し、各チームにはメンバーのアバターを並べる。チームのページは各メンバーのアーティストページへリンクする。アバターは、Accounts がアーティストの handle に対して配信するもの（`/profiles/{handle}/avatar`）を使う。アーティストの slug は handle の写しである。ログインしたAccountには、すでにライブラリにあるときにその旨と理由を「ライブラリにあります（Artist『…』）」のようにボタンに示す。理由には、そこに入れている購読（楽曲そのもの、そのアーティストやチーム、現在のEditionに楽曲を収録するPackage）をすべて挙げる。隣の「プレイ」リンクは、何も追加せずにプレイヤーの選曲画面でその譜面を開く（`?release=&chart=&from=`、[Be-Music Play](./player-browser.ja.md) を参照）。外部サイト・SNSでも普通のHTTPSリンクで配布できる。ネイティブアプリ・拡張機能・独自URIスキーム不要。

選曲画面では、プレイヤーが追加したものを最上位の **Be-Music Registry** フォルダ 1 つにまとめて見せる。Registry の全件は並べない。中には種類ごとのフォルダを置き、中身があるものだけを出す。**アーティスト**（ライブラリに追加したアーティストやチームごとのフォルダ。追加した Track はその公開者のフォルダ、リンクで直接開いたリリースはそのアーティストのフォルダに入る）、**Package**（追加した Package や外部カタログごとのフォルダ）、**Difficulty Table**（Registry から追加したものも Options のものも含むすべての難易度表）、**Course**、**Dan**、**Non Stop**（Registry の Course を種類ごとに。プレイヤーが自分で作った MY COURSES、MY DAN、MY NONSTOP とは分ける）。ライブラリから外したリリースは、これらのフォルダから消える。同じ譜面ファイル（SHA-256 が同じもの）を複数のリリースが配布しているとき、たとえば楽曲を登録し直したときは、フォルダには一番新しいリリースのものだけを 1 つ並べる。

これは LR2 スキンと beatoraja スキンの選曲画面である。標準の画面は代わりにライブラリを分類で並べる（[一覧](./scene-model.ja.md#ライブラリ)）。追加元の下で、アーティストとチームはクリエイターに、Package と外部カタログはパッケージに入る。難易度表と Registry の Course はそれぞれの分類に入る。リンクで直接開いたリリースや、コースの足りないステージのために読み込んだリリースは試遊の扱いで、最近と検索には出るがライブラリには入れない。ライブラリのカタログが並べる譜面をリンクでも読み込んだときは、カタログの行として 1 つだけ並べる。その行の id（`registry:{issuer}:{releaseId}:{chartId}`）はマニフェストのダイジェストを含まないので、リリースのメタデータが更新されても、お気に入りやカーソルの位置は外れない。

```text
https://play.be-music.app/library/add?type=artist&id={uuid}
https://play.be-music.app/library/add?type=team&id={uuid}
https://play.be-music.app/library/add?type=package&id={uuid}
https://play.be-music.app/library/add?type=track&id={uuid}
https://play.be-music.app/library/add?type=chart&id={uuid}
https://play.be-music.app/library/add?type=course&id={uuid}
https://play.be-music.app/library/add?type=table&id={uuid}
```

```mermaid
sequenceDiagram
  participant U as User
  participant P as Player
  participant A as Registry API
  participant D as Registry D1
  participant R as Delivery Worker
  U->>P: Add link / Search / Paste URL
  P->>A: Resolve target (read only)
  A-->>P: Display metadata and availability
  U->>P: Confirm Add to library
  Note over P,A: Sign in if necessary, then restore the pending intent
  P->>A: PUT subscription (access token)
  A->>D: Insert or return existing subscription
  A-->>P: Subscription + catalog reference
  P->>A: GET catalog (ETag)
  A-->>P: Entries and release references
  U->>P: Select chart and play
  P->>A: Resolve release manifest
  P->>R: Fetch selected assets
```

- GETのaddリンクで自動的に購読を作らない。対象情報を表示し明示的操作で更新する。未サインイン時はサインイン後に同じ追加確認へ戻す。redirect先は内部許可パスのみ。重複登録は冪等、ライブラリから外す操作は対象を指定して削除する。ゲストはローカルファイル再生と公開テストプレイを継続できるが、永続購読にはAccount（guest を含む）を使う（v0の方針）。PlayerはRegistry APIを、Scoreboardと同様にAccountsのアクセストークン（Registry を audience とする）で呼ぶ。
- アーティスト購読は本人名義の検索可能な公開Distributionの最新リリース、チーム購読はチーム名義の同等リリース、Track購読は当該Trackの公開Distributionの最新リリース、Package購読は最新Editionの固定収録を表示する。譜面購読（`chart`、論理的な譜面のID）は、その譜面のDistributionの最新リリースをその譜面に絞って表示する。最新リリースがその譜面を含まなくなると何も表示しない（[ADR 0061](./adr/0061-registry-chart-subscriptions.ja.md)）。`GET /v0/me/library/contains?type=&id=` は、対象がAccountのライブラリにある理由として、それをもたらす購読をすべて返す。譜面は、譜面自身の購読、その楽曲がライブラリにある理由、または現在のEditionでその譜面を選んでいるPackageによってライブラリに入る。チームメンバーの個人曲は自動的に含めない。Packageに含まれる外部アーティストをライブラリに自動で追加しない。
- Registry の購読はアカウント側（Registry D1）に保存し、端末間同期する。複数経路で同じリリース/Chartを取得した場合、どの一覧でも `(issuer, releaseId, chartId)` をキーに重複排除し、譜面はそれをもたらすアーティスト・チーム・Packageそれぞれのフォルダに入る。同じChart SHA-256やchart fingerprintでも素材またはリリースが異なるものは自動統合しない。作品集の固定旧版とアーティストの最新版は区別して表示する。記録（ベスト・ランプ）は既存どおり chart fingerprint で引くため、経路が違っても同じ譜面の記録を共有する。
- 購読直後・Player起動時・ページに戻ったとき・フォルダの手動再読み込み時に再検証し、プレイ中はリストや譜面を差し替えない。一定間隔での確認はしない。見ている最中のリストがひとりでに変わらないようにするためである。ETag/304を使い、カタログの変更はページングで取得する。WebSocketは不要。セッション切れで購読のAPIが拒否されたときは、セッションを更新してからもう一度呼ぶ。読めなかったカタログは前回の内容を残し、なくなったカタログ（404、410）は何も並べない。リリースの配信が止まった譜面はその旨を示し、開始しない。
- カタログとメタデータだけを登録時に取得し、キー音・BGA等は選曲時に必要分を取得する。キャッシュは既存の Cache Storage 方式（`services/remote-cache.ts`、`bemuse-chunk-store.ts`）に倣い、容量制限とLRU、利用者による削除を用意する。購読解除はプレイ履歴・スコア・他の購読経由の曲を削除しない。公開停止された曲は新規取得を拒否し履歴からは削除しない。購入・限定公開アクセスの権利は購読で付与しない。
- 外部URL（External）は公開ページURL、native catalog/manifest、Bemuse catalog/manifestを認識する。Registryの公開ページは自サービスの固定originで見分ける。曲のページはパスにIDがある。アーティスト・チーム・Package・コース・難易度表のページはパスにslugしかないので、プレイヤーがRegistryに問い合わせてIDを得る（`GET /v0/pages/resolve?path=`、§7）。外部ソースは既存の Bemuse サーバURL・難易度表URLと同じく Options の設定ドキュメント（アカウントで同期済み）に保存し、Registry に別のテーブル・APIを作らない。外部ソースはRegistryの楽曲として再公開しない。
- 外部URLの取得は Player が行い、Registry は代理取得しない。Player は既存の方式（直接fetch、CORSで拒否されたときだけ `/__url-load-proxy`）を使う。直接取得では credentials omit、size/time limit、schema validation を行う。ローカル/プライベートネットワーク宛、非HTTPS、資格情報入りURL、秘密トークン入りURLを登録しない。未知の形式は明示する。
- テストプレイに購読は要らない。楽曲・Package・コース・難易度表の公開ページの「プレイ」リンクは選曲画面でその譜面を開き、プレイヤーがそこから開始する。未対応profile、権利停止、取得失敗は明示し、誤って別譜面をプレイしない。

### 3.6 カタログ仕様（BMS Library Catalog v0.0.0）

BMS Release Manifest（§4）は個別リリース用。購読対象のカタログは別の公開JSON Schema `/schemas/bms-catalog/0.0.0.json` で定義する。catalogIdは購読対象ID、revisionは公開カタログの単調増加整数、PackageではEdition番号に対応する。停止等で同一Editionの表示可否が変わった場合はHTTP ETagを更新し、edition内容は改変しない。

```ts
interface BMSLibraryCatalogV0 {
  schemaVersion: '0.0.0';
  issuer: string; // HTTPS origin
  target: { type: 'artist' | 'team' | 'package' | 'track' | 'chart'; id: UUID; name: string };
  revision: number;
  editionId?: UUID; // package only
  updatedAt: DateTime;
  entries: {
    trackId: UUID;
    distributionId: UUID;
    releaseId: UUID;
    manifestURL: URI;
    manifestDigest: SHA256;
    title: string;
    artist: string;
    publisher: { id: UUID; kind: 'artist' | 'team'; name: string };
    chartIds?: UUID[]; // omit = all published charts
    charts?: CatalogChart[];
    position?: number; // package order
  }[];
  nextCursor?: string; // omitted if final page
}
```

`charts` は、エントリに含まれるプレイ可能な譜面をマニフェスト順に並べる。各要約には §4.3 の識別子と表示用メタデータ、譜面形式、元のパス、必要な機能を載せる。この項目を省略したカタログでは、クライアントが該当するマニフェストを取得する。`be-music-unconditional-v0` は、無条件の譜面内容に KaleidBeat の `#CONDITIONAL` ブロックの `#DEFAULT` の分岐を加えてノートを数え、FREE ZONE の終端は除く。`#IF` や `#SWITCH` の中にあるブロックは含めない。2026 年 12 月 29 日より前に公開したマニフェストには、同じ名前で別の規則の値が入っていることがある。走査結果はノートを数えたアルゴリズムを記録し、マニフェストはその名前を載せる。`durationMs` は、同じ内容の最終ノートの終端までの時間を表す。 譜面の要約には、直接取得できる試聴音と BANNER も載せられる。リリース共通の素材より、譜面で指定された素材を優先する。

カタログのページングは同一snapshot/ETagに結び付け、途中で変化した場合は先頭から取得し直す。snapshot は公開可否が変わるたびに generation ごとに生成して R2 に置き、カーソルは generation を含む。古い generation の snapshot は猶予期間後に削除し、そのカーソルは409/`catalog-changed`。snapshot の名前は、作ったコードのリビジョン（`catalogs/build.ts` の `CATALOG_BUILDER`）も表す。別のリビジョンが作ったカタログは、次に読むときに新しい generation として作り直す。全件同期完了時だけ削除を確定し、途中エラーで既存ライブラリを消さない。UUIDは発行元issuerと組み合わせる。Packageでは収録順を保持し、その他は公開順とIDで安定ソートする。停止・許諾撤回は最新カタログと配信時認可の双方に適用する。カタログ自体は配信許諾を付与しない。

### 3.7 コース・段位認定・難易度表（規範）

初期リリースでは、公開ページ、検索結果、Studio にコース・段位認定・難易度表を表示しません。専用ページとフォームは `SHOW_COURSES_AND_TABLES=true` で有効になり、無効の間は HTTP 404 を返します。v0 API と保存済みのデータ、公開済みの `header.json` と `data.json` は引き続き利用できます。

Registry は譜面の配信に加えて、譜面を参照するリストを登録・公開できる。どれも譜面を chart fingerprint とファイルハッシュで参照するだけで、音源や譜面ファイルを複製しない。Registry にない譜面（外部で配布されている譜面）も参照できる。

| 種類             | 内容                                                                                                 | 既存の形式との対応                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Course           | 複数の譜面を順に遊ぶコース。kind は `grade`（段位認定）、`expert`、`nonstop`。制約とトロフィーを持つ | `CourseDefinition`（`@be-music/player-engine/course`）。書き出しは beatoraja の `course/*.json`、LR2 の `.lr2crs`、難易度表 header の `course` |
| 段位認定         | `kind: 'grade'` の Course。別の型は作らない                                                          | 同上                                                                                                                                           |
| Difficulty table | 譜面にレベルを付けた一覧と、それに付属するコース                                                     | 難易度表の事実上の標準形式（HTML の `<meta name="bmstable">`、`header.json`、`data.json`）。beatoraja と Be-Music Play が URL から読める       |

- **所有と編集:** Publisher（アーティストまたはチーム）が所有し、§3.4 の権限表の Package の行に従う。難易度表は多人数で保守することが多いため、チームの editor が下書きを編集し、admin 以上が公開する。
- **識別:** Course の stage は chart fingerprint を必須とし、外部ツール向けに sha256 / md5 も持つ。外部の譜面の chart fingerprint は、Registry の chart_revisions と chart_identities、次に Scoreboard の確認済みの譜面ファイル（`confirmedChartFile`）から引く。Registry にない譜面は、作者が譜面ファイルで特定できる。サーバーはアップロードされた譜面ファイルを解析し、sha256、md5、chart fingerprint を chart_identities に記録する。ファイルそのものやほかの内容は残さない。編集ページでは、こうした譜面をステージや表の項目として追加できる。フィンガープリントの変更でこの記録が古くなると、ファイルを特定し直すまで検索では見つからない。公開時に course fingerprint（`bmcourse0:…`、Scoreboard と同じ `computeCourseFingerprint`）を計算して保持し、Scoreboard と同じランキングを共有する。chart fingerprint を引けない stage があるコースは下書きのまま公開できない。
- **版:** Course は公開ごとに不変の revision を作る。譜面や制約が変わると course fingerprint も変わる。難易度表は継続的に更新されるため、公開URL は最新版を返し、各公開を revision として履歴に残して差分を表示できるようにする。
- **段位:** Player の段位（dan rank）は従来どおりコース名から判定するローカルの記録である（[コースと段位認定](./course.ja.md)）。Registry に登録された段位認定コースであることは、公式な認定を意味しない。公式な認定の扱いは将来の ADR とする。
- **難易度表の内容:** 各 entry は `md5`（既存ツールとの互換のため必須）、`sha256`、`level`、`title`、`artist`、`url`・`url_diff`（配布元と差分の URL、HTTPS のみ）、`comment` を持つ。Registry の公開リリースを参照する entry は、その公開ページを `url` に入れる。非公開・unlisted・停止済みのリリースは掲載しない。データを読むたびに、掲載できなくなったリリースの entry を除く。
- **権利:** コースと難易度表は譜面を参照するだけで、配信許諾を与えない。外部 URL は利用者の入力であり、Registry はそれを取得しない（v0 ではリンク切れの検出もしない）。
- **配信:** 難易度表は `registry.be-music.app/tables/{slug}/`（HTML、`header.json`、`data.json`）として CORS 付きで匿名配信する。コースは API と各形式の書き出し（`.lr2crs`、beatoraja JSON）で提供する。
- **Player:** 難易度表の URL は、既存の Options の難易度表一覧（設定ドキュメント）と同じ経路で追加する。Course は自作コースとは別に、ID と版で端末に保存し、Be-Music Registry フォルダの種類別のフォルダに出す（§3.5、[ADR 0062](./adr/0062-registry-course-storage.ja.md)）。新しい版が出たら Player はそれを示し、プレイヤーが選んだときだけ取り込む。Built-in の選曲画面は `data_url` から難易度表の譜面をレベル別に並べる（[Be-Music Play](./player-browser.ja.md)）。これは Player 側の変更で、Registry の受け入れ条件には含めない。

## 4. BMS Release Manifest Specification v0.0.0

### 4.1 基本原則

一つのmanifestは一つの不変リリースを表す。Distributionは個別BMSの配布単位、Trackは楽曲（音楽作品）、Chartは論理的譜面、Chart Revisionは譜面原本バイト列の版、リリースはDistributionの配信版。v0では一つのDistributionに一つのTrackを持たせる。複数楽曲入りアーカイブは登録時に分割する。外部差分は別Distributionとして同一Trackへ関連付けられる（§3.4の承認後）。ファイル形式の名称は、記述するリリースにちなむ。Packageという語を作品集に充てるまではBMS Package Manifestと呼んでおり、旧スキーマURLはリダイレクトする。Packageは利用者向けのリリースの作品集（§3.4）で、このファイル形式とは別物である。

JSONはUTF-8、Content-Type `application/json; charset=utf-8`。バージョンはSemVer。v0 readerは0.xの未知の任意フィールドを無視すること。未知のmajor versionは `UNSUPPORTED_MANIFEST_VERSION`。開発中は `schemaVersion` を `0.0.0` に固定し、バージョンを上げずに形式とスキーマに互換性のない変更を加えられる。バージョン 1 以降は、互換性のない変更でメジャーバージョンを、任意項目の追加でマイナーバージョンを上げる。未知の必須capabilityは再生を拒否する。公開JSON Schemaを `/schemas/bms-release/0.0.0.json` で公開し、草案の形式に合わせて更新する。バージョン 1 以降、公開済みのスキーマはバージョンごとに固定する。JSON Schema Draft 2020-12を使用。スキーマは valibot の定義から生成し（Scoreboard と同じ `@valibot/to-json-schema` が Draft 2020-12 を直接出力する）、スキーマと生成型の整合テスト必須。`$schema`は任意の注釈であり、外部取得を検証時に行わない。

型・validator・JCS digest は runtime-neutral な共有パッケージに置き、Registry Worker、Container、Player が同じ実装を使う。パッケージは `@be-music/registry-schema` とする（[ADR 0046](./adr/0046-registry-schema-package.ja.md)）。

### 4.2 識別子とハッシュ

| 項目                                           | 規則                                                                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trackId / distributionId / chartId / releaseId | UUID v7（小文字、ハイフン付き）、レジストリ内で永続。外部発行者と合わせて識別。既存サービスは `crypto.randomUUID()`（v4）なので、v7 の生成器を共有パッケージに置く                                                    |
| revision                                       | distributionごとの正整数、1から単調増加。失敗等で欠番可、再利用不可                                                                                                                                                   |
| sha256                                         | 64文字小文字16進、元バイト列または当該blobのバイト列のSHA-256                                                                                                                                                         |
| md5                                            | 32文字小文字16進、原本譜面に限り互換検索用。整合性や認可に使わない                                                                                                                                                    |
| chartFingerprint                               | Be-Music Fingerprint の chart fingerprint（`bmfp0:…`、[Be-Music Fingerprint 仕様](./fingerprint-spec.ja.md)）。Scoreboard・コース・replay と同じキー。原本譜面とファイル拡張子から `@be-music/chart-model` で計算する |
| manifestDigest                                 | RFC 8785 JCSで正規化したmanifestのUTF-8バイト列のSHA-256。manifest自身に含めずAPI・ETagで提供                                                                                                                         |

譜面の改行・BOM・文字コード・空白・ファイル内容はハッシュ計算前に変更しない。同一譜面原本でも使用素材が違えばプレイ体験は同一とは限らない。ファイルハッシュは「同じファイル」、chart fingerprint は「同じに遊べる譜面」を表し、互いに代用しない。Scoreboard へは既存どおり chart fingerprint・play fingerprint とファイルの SHA-256/MD5 を送る。それに加え、ネイティブ履歴はreleaseId、manifestDigest、chartId、profileIdを保持する。RANDOM の結果・パーサ/判定のバージョンは既存の replay がすでに記録している。

### 4.3 型定義（規範的データモデル）

以下の型と制約をJSON Schemaへ落とし込む。スキーマだけでは表現できない参照整合性は独立validatorで検査する。`?`は省略可、`null`は明示的な型指定がある場合のみ許容。配列順序は意味のある箇所以外は発行者が安定化する。識別子とJSONキーの大文字小文字は [AGENTS.md](../AGENTS.md) の Naming Rules に従う（`manifestURL`、`licenseURL`）。

```ts
type UUID = string;
type SHA256 = string;
type MD5 = string;
type ChartFingerprint = string; // 'bmfp0:' + digest
type DateTime = string; // RFC3339 UTC
// URLはマニフェストURL基準の相対URI、またはHTTPS絶対URL
type URI = string;

// @be-music/chart-model の PlayModeLayoutId と同じ値
type Mode = '5' | '7' | '9-pms' | '9-bme' | '10' | '14' | '24' | '48' | `generic-${number}`;
// 原本ファイルの形式。.n2s は .pms を包むコンテナ（ADR 0042）、.lrx は独自形式（ADR 0043）。
// .bmc と .bmd は KaleidBeat の形式で、それぞれ拡張命令入りの BMS、シンセ音入りの BMS（ADR 0057）
type ChartFormat = 'bms' | 'bme' | 'bml' | 'pms' | 'bmc' | 'bmd' | 'bmson' | 'lrx' | 'n2s';
type FileRole = 'chart' | 'audio' | 'image' | 'video' | 'readme' | 'other';
interface BlobDescriptor {
  sha256: SHA256;
  size: number; // nonnegative safe integer; bytes
  mediaType: string;
  url: URI;
}
interface SourceFile {
  path: string; // distribution-root relative, not a URL
  role: FileRole;
  sha256: SHA256;
  size: number;
  mediaType: string;
  url?: URI; // 原本の配信を許諾したときだけ。role=chart の参照先には常に必須（§4.4）
}
interface Chart {
  chartId: UUID;
  format: ChartFormat;
  sourcePath: string; // exactly one sourceFiles entry with role=chart
  sha256: SHA256; // must equal source file sha256
  md5: MD5;
  chartFingerprint: ChartFingerprint;
  encoding: string; // decoder label e.g. shift_jis, utf-8; bmson=utf-8
  mode: Mode;
  title: string;
  subtitle?: string;
  artist?: string;
  subartists?: string[];
  difficulty?: number; // raw declared value, no forced interpretation
  level?: number; // finite, >=0
  bpm?: { initial: number; min: number; max: number };
  durationMs?: number;
  noteCount?: { value: number; algorithm: string };
  features: string[]; // e.g. random, stop, scroll, lnobj, event-bga
  requiredCapabilities: string[];
  assetRefs: string[]; // logical source paths, union of supported branches
  resolutionComplete: boolean;
  presentation?: { preview?: BlobDescriptor; banner?: BlobDescriptor };
}
interface Credit {
  name: string;
  role: 'music' | 'chart' | 'bga' | 'artwork' | 'vocal' | 'other';
  url?: URI;
}
interface Rights {
  // Publication requires confirmed grants for each enabled use.
  licenseExpression?: string; // SPDX expression if applicable
  licenseURL?: URI;
  attribution?: string;
  webPlayback: boolean;
  originalDownload: boolean;
  derivatives: boolean;
  bemuseDistribution: boolean;
}
interface BundleSlice {
  bundleId: string;
  offset: number; // absolute byte offset in the complete bundle
  length: number;
  sha256: SHA256; // hash of slice bytes
  mediaType: string;
}
// 一つの論理パスは単独blobかバンドル内の範囲のどちらか一方で表す
type AssetMapping = { sourcePath: string } & (
  | { blob: BlobDescriptor; bundleSlice?: never }
  | { bundleSlice: BundleSlice; blob?: never }
);
interface Profile {
  id: string; // unique, lower-case slug, e.g. native-original, native-web
  kind: 'original' | 'optimized';
  chartIds: UUID[];
  requiredCapabilities: string[];
  chartCapabilities?: Record<UUID, string[]>;
  assets: AssetMapping[];
  bundles?: { id: string; blob: BlobDescriptor }[];
  conversion?: { recipeId: string; toolchain: string; parameters: Record<string, string | number | boolean> };
}
interface Presentation {
  preview?: BlobDescriptor;
  artwork?: BlobDescriptor;
  banner?: BlobDescriptor;
  readmePath?: string;
  // 測定値だけを載せる。適用するゲインは再生側のポリシー（docs/loudness-normalization.md）が決める
  loudness?: {
    integratedLufs: number;
    truePeakDbtp: number;
    algorithm: string; // 測定器とミックスの版。Player の測定器と一致するときだけ Player が使う（§5.3）
    referenceChartId: UUID;
  };
}
interface BMSReleaseManifestV0 {
  $schema?: URI;
  schemaVersion: string; // 0.x.y
  issuer: URI; // HTTPS origin (no path/query/fragment)
  distributionId: UUID;
  trackId: UUID;
  releaseId: UUID;
  revision: number;
  publishedAt: DateTime;
  publisher: { id: UUID; kind: 'artist' | 'team'; name: string }; // 発行時点の名義のスナップショット
  track: {
    title: string;
    artist: string;
    genre?: string;
    description?: string;
    tags?: string[];
    credits: Credit[];
    links?: { label: string; url: URI }[];
  };
  rights: Rights;
  sourceFiles: SourceFile[];
  charts: Chart[];
  profiles: Profile[];
  presentation?: Presentation;
  distributions?: {
    originalArchive?: BlobDescriptor;
    compactArchive?: BlobDescriptor; // the download profile's files
    bemuse?: { manifestURL: URI; chartIds: UUID[] };
    ipfs?: { cid: string }; // optional; do not invent CID from SHA-256 alone
  };
  extensions?: Record<string, unknown>; // reverse-DNS namespace
}
```

### 4.4 制約・参照・公開manifest

- `sourceFiles`には当該公開プロファイルから参照可能な原本を載せる。公開されない原本（変換前の素材等）は別の内部source inventoryに保持する。最適化プロファイルだけを公開する場合でも、チャート原本は配信用に公開し、そのMD5/SHA-256とchart fingerprintを保持する。
- `SourceFile.url` は原本アクセスを許諾したときだけ含める。`Chart.sourcePath` が指すエントリには常に必須。アセット論理パスはURLなしのsource entryも参照可。非公開原本のパス・ダイジェスト自体も秘匿が必要な場合は登録を拒否するか別の将来仕様で扱う。
- `originalDownload=false` では `originalArchive` を省略する。原本プロファイルは公開しない。ただし原本譜面や再生に必要な変換済み素材を取得できることは許諾画面に明記する。
- `originalDownload=true` では、準備の段階でアップロードされた全ファイルを `originalArchive` にまとめる。ZIP は無圧縮（stored）で、各ファイルを元のパスに置き、名前は UTF-8 にする。各エントリーには、アップロードが記録したファイル自身の日時（§5.1）を入れる。DOS フィールドに現地時刻を、Info-ZIP の拡張タイムスタンプに時点を書く。日時のないファイルは DOS で表せる最も古い 1980-01-01 00:00 とし、拡張フィールドを付けない。同じファイルと同じ日時からは常に同じバイト列ができる。Registry は ZIP そのものを保存しない。この ZIP の全バイトは、各ファイルのパス・サイズ・日時・CRC-32 から決まる。そこで準備の段階ではこの一覧を ZIP の目録（`archives/{sha256}.json`、ZIP の SHA-256 で引く）として保存し、Delivery Worker が読まれるときに各ファイルの blob から ZIP 全体、またはその任意のバイト範囲を組み立てる。`originalArchive` はほかの blob と同じく SHA-256・サイズ・URL で表し、`Range` と `ETag` も保存されたファイルと同じに扱う。公開時には、目録と、目録が指すファイルの blob があることを確かめる。Delivery Worker は楽曲名をファイル名にした `Content-Disposition: attachment` で配信し、楽曲ページからリンクする。目録が別のバージョンのものか、目録がないリリースでは、目録を書き直すまで ZIP を配信しない。
- `originalDownload=true` かつ `derivatives=true` では、準備の段階で圧縮版 `compactArchive` も作る。同じ作り方の ZIP で、アップロードされた全ファイルのうち、ダウンロード用プロファイル（`native-web`）が変換したものを変換後のファイルに置き換え、拡張子を中身に合わせる（`kick.wav` は `kick.ogg`、`bg.bmp` は `bg.png`）。譜面は書き換えない。譜面が指す名前のファイルがないとき、LR2 と beatoraja は音声を Ogg、画像を PNG として探すからだ（[アセットファイルの探し方](./format-compat-bms.ja.md#219-アセットファイルの探し方)）。新しい名前のファイルが（大文字小文字を問わず）すでにアップロードされていれば、そのファイルはアップロードされたままにする。変換したファイルがなければ圧縮版は作らない。Delivery Worker は楽曲名に ` (compact)` を付けたファイル名で配信し、楽曲ページは原本の隣にリンクする。ダウンロードできるのは、リリースの権利が今も両方の許諾を持つ間だけ。圧縮版ができる前に公開されたリリースには作らない。
- `derivatives=false` の場合、変換済み音源、画像、プレビュー、BGA等を新規生成しない。原本素材はそのまま配信する。`originalDownload=true` なら `native-original`、そうでなければ素材をそのまま渡す `native-web` プロファイル（`passthrough-0`）を使う。準備を止めるのは `webPlayback=false` だけとする。
- `bemuseDistribution=true` はWeb再生、必要な変換、第三者プレイヤーからの取得を許諾していること。未許諾なら `distributions.bemuse` を省略。
- `sourceFiles.path` はUTF-8 NFC、`/` 区切り、相対パス。空要素、`.`、`..`、バックスラッシュ、NUL/制御文字、絶対パス、ドライブレター、URL形式を拒否。パス長はUTF-8 1024 bytes以下。ZIPのファイル名はブラウザが展開時にデコードし、デコード後のパスを送る。元のバイト列は保存しない。原本アーカイブは変更しない。
- パスはケースセンシティブ。一意であること。NFCまたはcase-foldで衝突する場合は自動上書きせずユーザーに修正を求める。大文字小文字・拡張子の代替解決は既存プレイヤーの規則（§5.2）を共有し、結果を確定記録する。
- URIはHTTPクライアントのURL resolverに従い、マニフェスト基準の相対URLまたはHTTPSのみ許可。`data:`, `file:`, `javascript:`, credentials入りURLは禁止。パスとURLを混同せずセグメント単位でエンコードする。自サービス発行のmanifestのファイルURLは当該リリース専用のDelivery Workerパスに限定する。
- chartIds、profileIds、bundleIds、source pathsは該当範囲内で一意。Chart.sha256とSourceFile.sha256が一致。chartFingerprint は原本から再計算した値と一致。profileのchartIdsはchartsの部分集合。assetsはsourceFiles内のパスのみ参照。チャートに必要な全アセットが各profileで解決できること（BGAなしprofileは明示的capability/制約が必要）。bundle sliceの範囲は `0 <= offset`, `0 < length`, `offset+length <= bundle.size`。ハッシュは実バイト列と一致。
- `resolutionComplete=false` の譜面は公開用profileの対象にしない。任意のRANDOM分岐を無視して公開してはならない。解析できない場合は理由を表示する。
- サイズ、時間、オフセットは非負の安全整数、BPMは有限正数、loudness の値は有限数。NaN/Infinity禁止。JSON重複キー拒否。最大manifest 8 MiB（初期設定）。文字列や配列の個別上限をJSON Schemaへ記述する。
- `requiredCapabilities` は実装が意味を定義した文字列のみ生成する。v0初期候補: `bms`, `bmson`, `lrx`, `audio-ogg-vorbis`, `audio-opus`, `event-bga`, `video-mp4`, `video-webm`, `dp`, `random`。capability辞書を仕様リポジトリで公開し、未知の必須値を拒否する。プレイヤーは対応profileを選び、非対応理由を表示する。
- `rights`は配信者申告の公開用要約であり権利保有の証明ではない。権利確認資料・個人情報はmanifestへ出さない。権利はリリース単位で記録し、現在の停止状態とPackage収録許諾（可変）はRegistry APIで解決する。収録許諾は不変manifestの権利スナップショットと分離する。

### 4.5 配信プロファイルとバンドル

譜面を指定して再生する場合は、その ID を含むプロファイルから選ぶ。譜面の `requiredCapabilities` と、プロファイルの `chartCapabilities[chartId]` に記載されたリソースの要件を使う。対応する項目がなければ、プロファイル全体の `requiredCapabilities` と譜面の要件を使う。選択したプロファイルから譜面ファイルと `assetRefs` のリソースを取得する。

`native-original` は許諾時のみ提供。2つの `native-web` は最適化profileで、一方はブラウザ再生向け、もう一方はLR2・beatoraja・ブラウザのどれでも読める小さいダウンロード向けである。Registryは、プレイヤーに試してほしい順でprofileを並べる。

- `native-web-opus`（ブラウザ向け）: このprofile向けに変換したファイルがあるときに作る。losslessの音声をOgg Opusに、BMP画像を可逆WebPに（§5.3.1）、BGA動画をWebMにしたもの（§5.3.2）。Opusの音声を含むときは `audio-opus` を要求する。
- `native-web`（ダウンロード向け）: このprofile向けに変換したファイルがあるとき、または原本をダウンロードさせないときに作る。losslessの音声をOgg Vorbisに、BMP画像を劣化のないPNGにし、動画はLR2とbeatorajaが再生できるようアップロードされたまま渡す。Vorbisの音声を含むときは `audio-ogg-vorbis` を要求する。何も変換しなかったとき、または `derivatives` の許諾がないときは、すべての素材をそのまま渡す（`passthrough-0`）。
- `native-original`: 原本をダウンロードさせてよいときに作る。すべてのファイルをアップロードされたまま渡す。

プレイヤーは、必要なcapabilityをすべて持つ最初の最適化profileを選び、なければ最初の原本profileを選ぶ（`selectManifestProfile`）。Be-Music Playは短いOgg Opusを `decodeAudioData` でデコードして、ブラウザが `audio-opus` を持つかを確かめる。持たないブラウザはダウンロード向けprofileを再生する。そのVorbisでは、音の先頭か末尾のサンプルがわずかに欠けることがある（§5.3.1）。各profileは、変換の有無にかかわらず、自分が配信するファイルをバンドルにまとめる。

音声は個別のblob、または任意のバンドルとして提供する。v0のネイティブ配信用バンドルは単純連結（ヘッダーなし、offsetはファイル先頭からの絶対位置）。範囲取得または全体取得に対応し、slice SHA-256で照合する。Bemuse互換バンドルは別形式（`.bemuse`、§6.3）とする。

Registryはドラフトの準備時に、profileの小さな素材をバンドルにまとめる。キー音が千個あるリリースは、まとめなければ千回のリクエストになり、プレイ開始を待たせるのはバイト数ではなくリクエスト数だからである。

- 1 MiB以下のファイルをバンドルに入れる。それより大きいファイル（動画、長い音声）と空のファイルは単独のblobのままにする。
- 1つのバンドルは最大8 MiB。パス順に入れるので、同じディレクトリのファイルは同じバンドルにまとまる。
- 複数のパスに現れる同じ内容のファイルは1回だけ収録し、ファイルが1つだけになるバンドルは作らない。
- バンドルは他のblobと同じ内容アドレスのblob（`files/{sha256}`）で、メディアタイプは`application/octet-stream`とする。

Be-Music Playは、プレイがバンドルのsliceを初めて読むときにバンドル全体を取得し、ほかのsliceも同じバイト列から切り出す。最後に読んでから30秒たつと手放す。

ファイル名を置換するために原本BMSを書き換えない。プレイヤーのresolverが論理パス→変換済み素材を解決する。変換済みBMSが互換用途に必要な場合のみ派生譜面として別ハッシュを付与する。

Be-Music Play は、バンドルから必要な範囲が 1 つで、その長さが全体の 4 分の 1 以下なら HTTP Range で取得する。複数の範囲を使う場合は、バンドル全体を一度取得する。Range リクエストに全体が返った場合は、必要な範囲を取り出してハッシュを照合する。

新しくバンドルに入る原本と音声・画像の変換結果は、個別の `blobs/{sha256}` に 0 バイトのオブジェクトを作る。R2 のメタデータにバンドルの SHA-256、全体のサイズ、開始位置、長さを記録し、個別取得ではその範囲だけを読む。既存の個別ファイルや参照はそのまま使う。GC は有効な参照の先にあるバンドルも残す（[ADR 0053](./adr/0053-registry-bundle-slices.ja.md)）。

### 4.6 URL例

```text
https://registry.be-music.app/v0/distributions/{distributionId}/releases/{revision}/manifest
https://registry.be-music.app/v0/releases/{releaseId}/manifest
https://{USER_CONTENT_ORIGIN}/releases/{releaseId}/files/{sha256}
https://{USER_CONTENT_ORIGIN}/releases/{releaseId}/bemuse/bemuse-song.json
```

`{USER_CONTENT_ORIGIN}` は公式の環境では `usercontent.be-music.app`（preview は `usercontent.preview.be-music.app`）。セルフホストでは設定で変えられる（[サービスと環境](./services.ja.md) §5）。公開ポインタ（latest）は可変、revision manifestは不変。ただし公開停止時はアクセス拒否。永続的にアクセス可能という意味でのimmutableではない。

再解析した譜面情報がある場合、カタログとリリース詳細は `?metadata={digest}` 付きのマニフェスト URL と、それに対応するダイジェストを返す。この URL では、同じリリースの補完版マニフェストを取得できる。クエリのない URL は、公開時のマニフェストとダイジェストを引き続き返す。どちらにもリリースの公開範囲と公開停止が適用される。クライアントは Registry が返す `manifestURL` をそのまま使う。

フィンガープリントの計算方法を変えたあとは、モデレーターが `POST /v0/admin/fingerprints/recompute` で保存済みの値を計算し直せる。既定は読み取り専用。各リリースの譜面ファイルから計算して上記の写しを作り、続いて各コースの最新の revision を更新する。[運用手順 §5.3](./registry-operations.ja.md#53-フィンガープリントの再計算)を参照。

## 5. 登録・変換パイプライン

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Registry API
  participant R as R2
  participant W as Workflow
  participant C as Container
  participant D as D1
  B->>A: create draft + upload session
  loop 16 MiB parts
    B->>A: upload part (stream)
    A->>R: uploadPart
    A-->>B: ETag
  end
  B->>A: complete upload
  A->>R: complete multipart + HEAD
  B->>A: この公開範囲で登録
  A->>D: 設定と権利・ファイル一覧・解析ジョブを保存
  A->>W: start or reconcile job
  W->>R: 譜面を読み込む
  W->>W: 解析・検証
  W->>R: 解析結果を保存
  W->>D: SCANNED / NEEDS_FIX
  W->>D: 解析成功後に配信準備を予約
  D-->>W: 処理枠が空き次第開始
  W->>C: convert, package, verify
  C->>R: immutable blobs + manifests
  W->>D: Apply the selected release visibility
  B->>A: Check the result
  A-->>B: Release details
```

### 5.1 アップロード

MUST: R2 multipart APIを使用。Upload Workerはブラウザからのパートをstreamで渡す。パート番号・長さ・セッション所有者・有効期限・quotaを検査する。最終パート以外16 MiB固定（R2の最小5 MiBを満たす）。セッションにuploadIdとR2 keyを保存し、クライアントが任意keyを指定できないようにする。ETagは転送管理用でありSHA-256ではない。完了時に全パート・総サイズを照合し、サーバ側でSHA-256を計算する。

初期は認証済みUpload Worker経由を採用する。直接R2へのpresigned PUT/UploadPartは負荷計測後に採用可。署名URLを使うなら短命、固定key/part、CORSの正確なorigin、完了後の検証・quotaを必須とし、長期R2 credentialをブラウザへ渡さない。

フォルダ入力の標準は相対パス付きファイルinventoryとファイル単位のアップロード（小ファイルはstream PUT、大ファイルはmultipart）。小さいファイルはまとめて送ってよい。`POST /v0/drafts/:id/upload-bundles` は、無圧縮で格納したエントリの ZIP（ファイルの合計 16 MiB まで、500 エントリまで）を受け取り、各ファイルをそれぞれ完了したアップロードとして記録する。数千個のキー音があるフォルダでも、ファイルごとに 3 回ではなく数回のリクエストで済む。圧縮したエントリは拒否するので、本文より大きく展開されるエントリはない。レート制限ではバンドル 1 つを 1 回のアップロードとして数える。Workerはバンドルのファイルを丸ごと持つので、そこで各ファイルのSHA-256を計算し、R2に書き込み時に検証させ、アップロードと一緒に記録する。scanはそのうちchartだけを読む。単独で送るファイルはパートに分けて1ファイルにつき3パートずつ並行に送り、Workerが各パートをR2に保存する間も接続を遊ばせない。各ファイルのsessionをdraftに紐付け、全件の送信後、ブラウザがファイル一覧を確定し、解析を開始する。オプションとしてWeb Worker/OPFSによるストリーミングZIP生成を認めるが必須としない。巨大なBlobを丸ごとメモリに保持しない。元ファイルのバイト列は保持し、生成ZIPは「作者提供の原本ZIP」と区別する。

各ファイルには最終更新日時を付けて送ります。`uploads` と `upload-claims` では `modifiedAt` に、バンドルでは各エントリーの DOS フィールドと拡張タイムスタンプに入れます。日時は秒までの ISO 8601 で、日時を付けた時計の UTC オフセットを添えます（`2008-05-01T21:30:13+09:00`）。こうすると、楽曲が提供する ZIP（§4.4）に時点と、拡張タイムスタンプを読まないアーカイバーが表示する現地時刻の両方が残ります。ブラウザは、選んだファイルには `lastModified` をブラウザの時計で付けます。ZIP から取り出したファイルにはエントリーの日時を使います。拡張タイムスタンプか NTFS 時刻があればそれに DOS 時刻から割り出したオフセットを添え、DOS 時刻しかなければブラウザの時計で読みます。DOS の 1980-01-01 00:00 しかないエントリーは日時を記録していないものとして扱います。コンパクト ZIP の変換済みファイルは、変換元のファイルの日時を引き継ぎます。日時のないファイル（Registry が日時を保存するようになる前にアップロードしたものを含む）の扱いは §4.4 のとおりです。

ブラウザは draft のファイルを次の順に読み、送ります。

```mermaid
flowchart TD
  zip["ZIP：Web Worker で展開<br/>日時はエントリーから"] --> list
  folder["フォルダー・ファイル<br/>日時は lastModified から"] --> list
  list["ファイル一覧<br/>path、size、modifiedAt"] --> sent["送信済みのファイルを除く<br/>GET uploads"]
  sent -->|1 KiB 以上| claim["ハッシュを計算して申告<br/>upload-claims"]
  sent -->|それ未満| queue
  claim -->|受理| held["送らない<br/>保存済みの blob を使う"]
  claim -->|受理されない| queue["送信キュー<br/>大きいファイルから、8 本並行"]
  queue -->|大きい| parts["uploads と part<br/>16 MiB、3 つずつ"]
  queue -->|小さい| bundles["upload-bundles<br/>16 MiB までの無圧縮 ZIP"]
```

どの方法で届いたファイルも、Upload Worker は `upload_sessions` の 1 行として記録します。

```mermaid
flowchart TD
  subgraph requests[リクエスト]
    bundle[upload-bundles]
    upload[uploads と part]
    claimed[upload-claims]
  end
  bundle --> staging[("R2 staging<br/>未検証のファイル")]
  upload --> staging
  claimed --> blobs[("R2 blobs<br/>何も書かない")]
  staging --> sessions["D1 upload_sessions<br/>path、size、sha256、modifiedAt"]
  blobs --> sessions
  sessions --> commit["ファイル一覧を確定し<br/>スキャンをキューに入れる"]
```

Registry がすでに blob として持っているファイルは、もう一度送りません。ブラウザは 1 KiB 以上のファイルを送る前に Web Worker でハッシュを計算し、`POST /v0/drafts/:id/upload-claims` で申告します。

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant W as Upload Worker
  participant R as R2 ARTIFACTS
  B->>B: 各ファイルの SHA-256 と証明
  B->>W: upload-claims（path, size, sha256, proof）
  W->>R: blobs/{sha256} を読む
  W->>W: サイズと証明を照合
  W-->>B: items（受理）、deferred
  B->>W: 残りのファイルだけ送る
```

- **対象**: Registry のすべての blob です。どの Publisher が保存したかは問いません。ただしハッシュだけでは申告できません。公開 manifest には、ダウンロードを許可していない原本も含めて、全原本の SHA-256 が載っているためです。
- **所持の証明**: `proof` は、`be-music-registry-claim-v1\n{draftId}\n`（UTF-8）にファイルのバイト列を続けたものの SHA-256 です。ファイル全体を持っていないと計算できず、その draft でしか通用しません。Worker は blob を読んで照合します。
- **応答**: `items` は受理した申告です。blob がない、サイズが違う、証明が合わない、のどれでも同じように `items` から外し、理由は返しません。`deferred` はそのリクエストで確認しきれなかったパスです。1 リクエストで確認するのは 512 MiB までで、申告されたサイズで数えるため、応答は Registry が何を持っているかに左右されません。先頭のファイルは必ず確認します。ブラウザは deferred のファイルを申告し直し、それ以外は通常どおり送ります。
- **上限**: 1 リクエストにつき 200 ファイル、JSON は 64 KiB までで、アップロードのレート制限に数えます。申告したファイルも送ったファイルと同じく draft の quota に数え、同じパスの以前のファイルを置き換えます。ファイルを 1 つでも受け入れたリクエストは、監査ログ `upload.claim` を 1 行残します。
- **セッション**: 申告したファイルは、`source = 'blob'` で完了済み、SHA-256 付きの `upload_sessions` の行になります。staging には何も書きません。スキャンと prepare はこのファイルを `blobs/{sha256}` から読み、保存し直しません。その時点で blob がなくなっていれば、ジョブは再試行せずに失敗し、アップロードし直すファイルを示します。
- **失敗時**: 申告は転送を省くためだけのものです。ハッシュ計算やリクエストに失敗したら、ブラウザはこれまでどおりファイルを送ります。アップロードを止めるのはセッション切れだけです。

有効な draft の完了済み `source = 'blob'` セッションが指す blob は、参照されている blob です。blob の GC（§9.3）は消してはいけません。

### 5.2 検証・解析

スキャンは次の手順で進む。各手順の規則は後に続く。

```mermaid
flowchart TD
  read["ファイル一覧を読む<br/>upload_sessions"] --> parse["譜面を解析する<br/>chart-parser、アセット参照"]
  parse --> report["レポートを R2 staging に保存し<br/>楽曲情報の空欄を補う"]
  report -->|エラーあり| fix[NEEDS_FIX]
  report -->|エラーなし| scanned[SCANNED]
  scanned --> queued["権利が許せば<br/>prepare をキューに入れる"]
  details["作者が登録情報を送る<br/>設定、権利、公開範囲"] --> queued
```

- Registryが受け取るのは個々のファイルで、ZIPはアップロード前にブラウザが展開する。各ファイルのパスと容量、下書き全体の合計をチェックする（§9.3）。scanはファイルの種類を拡張子で判断する。
- BMS/BME/BML/PMS/BMC/BMD/bmson/`.n2s` の原本MD5/SHA-256と chart fingerprint を計算する。LRX（`.lrs`、`.lrh`）はまだ解析しない。ファイルは保管し、未対応の形式として報告する。`.bmc` は BMS として、`.bmd` は Player と同じくオブジェクト ID を 62 進で読む（[ADR 0057](./adr/0057-bmd-synthesis.ja.md)）。UTF-8/BOM、CP932/Shift_JIS等の文字コード判定。曖昧な場合は選択させる。bmson JSONはUTF-8として検証する。
- 同一楽曲の候補を提示するが、タイトル文字列やハッシュだけで別作者の楽曲に自動統合しない。候補には Registry 内の Track と、Scoreboard の `chartset`（BMS Search の作品）を使う。chartset との対応は参考情報として記録し、Track の所有や権限には使わない。1 時間ごとの処理で公開中の Track の chartset を記録し（`tracks.chartset_id`）、ドラフトのページには、譜面が分類されている作品と、Registry にある同じ作品のほかの Track を表示する（[ADR 0055](./adr/0055-registry-scoreboard-bindings.ja.md)）。共通フォルダprefixを除く場合はパス参照を検証する。
- BPM/STOP/SCROLL/RANDOM/LN/BGA/モード等を既存parser（`@be-music/chart-parser`。Worker か Workflow の中で動かす）と `@be-music/chart-model` で抽出する。noteCountはアルゴリズムと版を明記。RANDOMは分岐ごとに依存素材を確認し、探索上限超過は警告ではなく対象譜面の公開をブロックする。
- BMSのアセット参照のケース、相対パス、拡張子代替を既存playerと同一にする。規則は runtime-neutral な `@be-music/chart-model`（`resolveChartAssetKey`、`resolveChartAudioKey`、`resolveChartBGAKey` と、それらがたどる候補の一覧）にある。Web プレイヤー、Container、ディスクから読むプレイヤーは、それぞれ大文字小文字を区別しないファイル索引を lookup として渡す。欠落音源、競合、壊れたファイルを分類する。BGAがないこと自体はエラーではない。リリースが配信するのは、譜面が参照するファイルである。プレイヤーが読み込む音（有効な `#EXWAV` があるスロットでは、`#WAV` ではなく `#EXWAV` のファイル）、解決できた `#PREVIEW` のファイル（bmson では `preview_music`）、BGA（`#VIDEOFILE` と `#MOVIE` の動画を含む）、ヘッダー画像がこれにあたる。`.bmd` の `#WAV` のうちシンセ音を定義するものはファイルを指さないので、欠落にならない。そうした譜面の `#SOUNDFONT` のファイルは譜面のアセットに含める。ドラフトにその音源がなければ警告にとどめる。Player は既定の音源で鳴らすからである。`#MIDIFILE` のファイルも、その譜面の `#SOUNDFONT` とともに譜面のアセットに含める。ドラフトに MIDI ファイルがなければ警告（`missing-midi`）にとどめる。Player は MIDI なしで譜面を再生するからである。

### 5.3 メディア変換

| 対象         | 初期方針（測定後に調整可）                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nativeキー音 | 原本許諾時は原本。ブラウザ向けprofileはOgg Opus（`web-opus-0`）、ダウンロード向けprofileはOgg Vorbis（`bemuse-ogg-0`）（§5.3.1）                                                 |
| Bemuseキー音 | Ogg Vorbis。ダウンロード向けprofileの変換を使う。オリジナル参照名と`.ogg`代替解決の挙動をBemuseで確認                                                                            |
| 画像         | アルファのないBMPを、ブラウザ向けは可逆WebP（`web-webp-0`）に、ダウンロード向けはPNG（`web-png-0`）にする。画素は変えない。ほかの画像はそのまま                                  |
| 動画         | ブラウザ向けは、動画の複数の形式のうち最大のもの、またはブラウザが再生できない形式をWebMのVP9にする（`web-vp9-0`）。ダウンロード向けは元のまま（§5.3.2）                         |
| SoundFont    | `.bmd` 譜面が指定する音源を、譜面が鳴らす部分だけに削り、ブラウザ向けは Ogg Vorbis サンプルの SFe バンクにする（`soundfont-sfe-vorbis-0`）。ダウンロード向けは元のまま（§5.3.3） |
| Preview      | 譜面の `#PREVIEW` が指定するファイル。どの譜面にも指定がなければ、譜面の最も音量の大きい30秒をOgg Vorbisにする（`preview-ogg-0`）（§5.3.4）                                      |
| ラウドネス   | 任意。Player と同じ測定器・ミックスで測れる場合だけ `presentation.loudness` に載せる（下記）                                                                                     |

音声素材を個別に正規化しない。キー音の音量バランス、先頭無音、長さ、サンプル位置、BMSONの音声切り出し、ループ等を維持する。codec delay/paddingやサンプルレート変換によるズレをfixtureで測定する。素材の最適化で再現性が失われる場合は原本profileまたはlossless fallbackを用意し、無理に変換しない。

#### 5.3.1 Web向けレシピと測定結果

`derivatives` の許諾があれば、prepareジョブは譜面が使う素材をContainerで変換する。レシピIDは、FFmpegの引数とtoolchainを表す（`src/convert/recipes.ts`）。一度変換したファイルはこのIDで使い回すので、出力が変わるレシピには新しいIDを付ける（[バージョンとマイグレーション](./versioning.ja.md#6-サービス)）。

| レシピ         | 入力                                 | 出力       | パラメーター                                                                                          |
| -------------- | ------------------------------------ | ---------- | ----------------------------------------------------------------------------------------------------- |
| `web-opus-0`   | WAVまたはFLAC、50 ms以上、32 MiB以下 | Ogg Opus   | libopus、96 kbit/s VBR（モノラルは48 kbit/s）、フィルターなし。FFmpegが最も近いOpusのレートに変換する |
| `web-webp-0`   | 1・4・8・24 bit/pixelのBMP           | WebP       | 可逆、`-compression_level 4 -quality 75`、拡大縮小なし                                                |
| `bemuse-ogg-0` | WAVまたはFLAC、32 MiB以下            | Ogg Vorbis | libvorbis、quality 3、フィルターなし。サンプルレートは変えない                                        |
| `web-png-0`    | 1・4・8・24 bit/pixelのBMP           | PNG        | 可逆、`-pred mixed`、拡大縮小なし                                                                     |

ブラウザ向けprofileは前の2つを、ダウンロード向けprofileは後ろの2つを使う。どの設定でも画素は同じで、設定が変えるのはエンコードにかかる時間とファイルの大きさである。以前のレシピ（`-compression_level 6 -quality 100`）はあらゆる符号化方法を試すため、640×480の画像4種類ではその次のレシピ（`-quality 90`）の6〜18倍の時間がかかり、ファイルは最大でも1.5%しか小さくならなかった。`web-webp-0`はmethodも下げた。生成した画像8枚（arm64、FFmpegを1スレッドで実行）では、かかる時間が一つ前のレシピの63〜64%になり、ファイルは1.0〜1.7%大きくなった。

- Opusはステレオの音を96 kbit/sにする。Xiphが保存用の音楽に勧める96〜128 kbit/sの下限である。2014年7月の公開マルチフォーマットリスニングテスト（listening-test.coresv.net）では、96 kbit/sのOpus 1.1が5点満点で4.65となり、AAC（4.40）、Ogg Vorbis（4.24）、128 kbit/sのMP3（4.24）を上回った。モノラルの音はその半分の48 kbit/sにする。チャンネル数はWAVやFLACのヘッダーから読み、読めない音はステレオのレートにする。以前のレシピはどの音も128 kbit/sにしていた。
- すでに非可逆の音声（Ogg、MP3、AACなど）は変換しない。再変換しても劣化が増えるだけである。
- ヘッダーがレシピに合わないファイル、FFmpegが読めないファイル、変換しても小さくならないファイルは、そのまま渡す。つまりprofileは、各パスを変換後のファイルか原本のどちらかに対応づける。
- 譜面のどれかが `#EXWAV` の周波数指定（`f`）で音を鳴らすドラフトでは、音声を1つもOpusに変換しない。プレイヤーはその音の高さをファイルのサンプルレートを基準に決めるが、Opusはそのレートを保たないからである。Vorbisはレートを保つので、ダウンロード向けprofileではこれらも変換する。
- 変換後のファイルは、自身のSHA-256を名前とするblobになる。その場所か、変換しなかった理由を、レシピと元のSHA-256ごとにD1の `derived_files` テーブルに記録する。prepareは全ファイルの記録を1回のクエリで読むので、再実行でも、同じファイルを含む別のdraftでも、残りだけを変換する。

**2026-12-08に測定。** 合成したキー音のfixture（先頭サンプルのクリック、先頭50 msの無音、8 bitの11 kHzと22 kHz、48 kHz、96 kHz 24 bit、64〜4,000サンプルの音、1秒ごとにクリックが入る30秒の音、左右で音量の違う音、フルスケールの矩形波）を固定したFFmpegでエンコードし、macOSのChrome 158、Firefox 161、Safari 27.2で、44.1 kHzと48 kHzの `decodeAudioData` によりデコードした。結果は、同じ方法でデコードしたWAVと比べている。

| コーデック       | ブラウザ | WAVに対する長さ                                                    | 音の始まり                             |
| ---------------- | -------- | ------------------------------------------------------------------ | -------------------------------------- |
| Opus 128 kbit/s  | Chrome   | −1〜+2フレーム                                                     | 変わらない                             |
| Opus 128 kbit/s  | Firefox  | 0〜+1フレーム。400サンプル以下の音では+196〜+312                   | 変わらない                             |
| Opus 128 kbit/s  | Safari   | 0〜+2フレーム                                                      | 変わらない                             |
| Vorbis quality 5 | Chrome   | 末尾の128〜256サンプル（元のレート）が欠ける。64サンプルの音は失敗 | 変わらない                             |
| Vorbis quality 5 | Firefox  | 変わらない                                                         | 変わらない                             |
| Vorbis quality 5 | Safari   | 59〜557フレーム短い。64サンプルの音は空になる                      | 先頭の最大819フレーム（17 ms）が欠ける |

- Opusにはpre-skipがあり、レートも48 kHzになるが、長さは保たれる。デコーダーがpre-skipを捨て、granule positionに合わせて末尾を切るからである。30秒の音のクリックは、0・9・19・29秒のどれも同じフレームに来る。
- 音量の差は0.1 dB以内で、左右のバランスも変わらない。これはどちらのコーデックでも同じである。フルスケールの矩形波は浮動小数点で1.3のピークにデコードされ、クリップしない。
- Firefoxは、パケットが1つだけのOpusストリームをpre-skipの分だけ長くする。`web-opus-0` が50 ms未満の音を変換しないのはこのためで、そうした音は変換しても得が小さい。
- SafariはOgg Vorbisの音の先頭を落とす。先頭サンプルのクリックは7 dB小さくなった。Chromeは末尾を落とす。作者がアップロードしたOgg Vorbisの音でも同じことが起きるが、Registryはそれらを変えない。
- fixtureは以前のレシピと同じ128 kbit/sでエンコードした。長さを保つpre-skipとgranule positionはビットレートに左右されないので、96 kbit/sと48 kbit/sでも長さは保たれるはずである（推測で、測り直していない）。
- サイズ: 0.5秒・44.1 kHz・ステレオのWAV 88,244バイトは、128 kbit/sのOpusで8,716バイトになる。30秒のものは5,292,044バイトから406,129バイトになる。
- 画像: どのfixture（24 bit、アルファマスクあり・なしの32 bit）でも、PNGの画素はBMPと一致した。256×256・24 bitのBGAフレームは196,662バイトから2,005バイトになる。
- **2026-12-10に測定**した、1つのパッケージの8 bit BGA BMP 60枚: BMPで3,468,238バイト、PNGで1,067,803バイト、固定したFFmpegの可逆WebPで749,632バイト。どの画素もBMPと一致した。quality 80の非可逆WebPは383,524バイトだったが、レイヤーBGAが抜き色にする真っ黒な画素の4.4%が別の色になったので使わない。libwebpは透明な画素の下の色を変えることがあるので、アルファのないBMPだけを変換する。不透明な画像はアルファなしで書き出されるため、Be-Music PlayはBMPのときと同じく `#EXBMP` の抜き色を当てる。LR2とbeatorajaはWebPを読めないので、ダウンロード向けprofileはPNGにする。

以上から、ブラウザ向けprofileはOpusにする。測定したどのブラウザでも、サンプルを欠かさずにデコードできる。ダウンロード向けprofileはLR2とbeatorajaが再生できるOgg Vorbisにする（Opusを再生できるかは確かめていない）。ブラウザがこれを再生するのはOpusを持たないときだけで、その場合は上のとおりサンプルが欠けることがある。Bemuse向けの書き出しは同じVorbisをまとめるので、各音声のVorbis変換は1回で済む。

#### 5.3.2 動画

`derivatives` の許諾があれば、prepareジョブは、譜面が使うBGA動画もブラウザ向けprofileのために変換する。

| レシピ      | 入力                                                                                                     | 出力      | パラメーター                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| `web-vp9-0` | MPEG-1/2（`.mpg`、`.mpeg`、`.m1v`、`.m2v`）、AVI、WMV、または動画の複数の形式のうち最大のもの。1 GiB以下 | WebMのVP9 | libvpx-vp9、`-crf 32 -b:v 0`、`-deadline good -cpu-used 5`、4:2:0、最初の映像ストリームのみ、拡大縮小なし |

- 各フレームのタイムスタンプを保つ（`-fps_mode passthrough`）。可変フレームレートは可変のまま残り、BGAの同期は変わらない。フレームの追加・間引き・リサイズはせず、音声は含めない。
- 1つの動画が、同じフォルダーに同じ名前の複数の形式（`bga.mpg`、`bga.wmv`、`BGA.mp4`）でアップロードされることがある。その場合、動画用のContainerが各ファイルのフレームサイズを測り（FFmpegがファイルを開くときに表示するものを読む。イメージに `ffprobe` はない）、幅×高さが最大のものを形式に関係なく変換する。同じ大きさなら譜面が解決するファイルを選ぶ。測れないファイルは候補から外す。1つの形式でしかアップロードされていない動画は測らない。
- それ以外のMP4、WebM、QuickTime、Matroskaの動画はそのまま渡す。そのコーデックを再生できるブラウザならファイルごと再生でき、それ以外はBe-Music Playがディスク上のフォルダーのときと同じく自分でトランスコードする。
- `native-web-opus` は、変換した動画を譜面が解決するパス（`bga.mpg`、プレイヤーがかわりに選ぶ場合は `bga.mp4`）のまま、メディアタイプ `video/webm` で配信する。`native-web` と `native-original` はアップロードされたファイルを配信する。LR2とbeatorajaはこれを再生でき、どの形式でも再生できるブラウザはない。
- この変換のためにprofileがcapabilityを要求することはない。Be-Music Playは動画のコンテナーをパスではなく先頭のバイト列から判定する。WebMを再生できないブラウザでは、原本のときと同じくプレイヤー自身のFFmpegがトランスコードする（推定。該当するブラウザでは測定していない）。
- 変換後のほうが大きくなっても、変換した動画を配信する。再生できるようにするための変換だからである。FFmpegが変換できない動画と、45分で終わらない動画は、そのまま渡す。
- H.264でも同じブラウザで再生できるが、libopenh264が必要になる。固定しているLGPLビルドが持つH.264エンコーダーはこれだけである。

動画はRPCで渡すには大きく（32 MiBまで。`MAX_CONVERSION_INPUT_BYTES`）、1回の呼び出しで待てる時間より長くかかる。そこで専用のContainer、`standard-2`（1 vCPU、6 GiB、ディスク12 GB）の `registry-video-converter-object` で動かし、変換を一歩ずつ進める短い呼び出しで操作する（§5.4）。

```mermaid
sequenceDiagram
  participant J as prepareジョブ
  participant D as 動画用Durable Object
  participant C as Container
  participant R as R2
  participant B as D1
  J->>D: advance(原本)
  D->>R: 原本を読む
  D->>C: 入力を書き、FFmpegを切り離して起動
  D-->>J: running
  loop 1〜5秒ごと
    J->>D: advance(原本)
    D->>C: 状態を確認
    D-->>J: running
  end
  J->>D: advance(原本)
  D->>C: 状態を確認し、出力を読む
  D->>R: blobs/<SHA-256> に保存
  D-->>J: done（SHA-256、サイズ）
  J->>B: derived_files に記録
```

- Durable Objectが、原本をR2からContainerへ、結果をContainerからR2へストリームで流す。動画がWorkerのメモリに載ることはなく、Containerにはネットワークも認証情報も要らない。
- 変換は、レシピと原本のSHA-256を名前にしたディレクトリーの中で進み、同じ原本は常に同じインスタンスに送る。そのため、止まって再びclaimされたprepareジョブは動いている変換をそのまま引き継ぎ、同じ動画を持つ2つのドラフトは1つの変換を共有する。
- Containerが再起動すると変換は失われ、次の呼び出しが原本を送り直す。ジョブは待つあいだleaseを延長する。

**2026-12-08に測定。** BMSパッケージのBGA動画17本（MPEG-1の `.mpg` 6本、`.mpeg` 2本、`.m1v` 1本、MS-MPEG-4 v3・WMV2・WMV3・VC-1のWMV 5本、MPEG-4と無圧縮のAVI 3本。256×256〜1280×720、24〜59.94 fps、合計465 MiB）を、レシピの引数のまま、Apple M5の1スレッドでFFmpeg 9.1により全編変換した。固定しているFFmpegでは、各動画の先頭10秒をエミュレーション上でエラーなく変換し、切り離した起動・状態確認・読み戻しのコマンドをContainerのユーザーで実行した。

| 項目                                   | 結果                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| 変換できた数                           | 17本中17本。どの出力もフレーム数が原本と同じ（1〜9,973）                                      |
| タイムスタンプ                         | 原本との差は1 ms以内（WebMの分解能）。29.97 fpsの1本を含む3本で確認                           |
| サイズ                                 | 465 MiBが185 MiB（40%）に。640×480のMPEG-1の1本は24.1 MiBから26.2 MiBに増えた                 |
| 時間（Apple M5の1スレッド）            | 動画の長さの0.1〜1.6倍、平均0.5倍。512×512・59.94 fpsの166秒に261秒                           |
| `-deadline realtime -cpu-used 8`       | 4〜13倍速いが、合計で28%大きい。変換は1回で、ダウンロードはプレイのたびに起きるので採用しない |
| blobからの再生（256×256のVP9）         | macOSのChrome 158、Firefox 161、Safari 27.2で再生できた                                       |
| 同じblobの型を `video/mpeg` にした場合 | ChromeとFirefoxは再生する。Safariは長さを0と報告し、フレームを表示しない                      |

最後の行が、プレイヤーがコンテナーをバイト列から判定する理由である。変換した動画のパスは `.mpg` のままだからである。

**preview環境で確認（2026-12-08）。** キー音1つと動画2本（AVIに入った1280×720のMPEG-4の30秒、8.1 MiBと、256×256のMPEG-1の先頭8秒）を持つドラフトの準備は、リクエストから115秒で終わった。2つのContainerはどちらも停止した状態からの起動である。これで、テストが確かめていない経路、つまり標準入力にストリームを渡すContainerの `exec`、切り離して動かすFFmpeg、Durable ObjectからR2へのストリームが動くことを確認した。AVIは5,871,129バイトになり、M5での結果より15バイト小さい。M5ではFFmpegだけで40秒かかった。保存されたblobのSHA-256はmanifestの値と一致し、Chrome 158のBe-Music Playは `native-web-opus` profileの動画をトランスコードせずに表示した。

**未測定。** Containerの起動を除いた、CloudflareのvCPUでの変換1回の時間。上の結果から、M5の3倍以内とわかる。3倍とすると、59.94 fpsの動画は13分、一般的な2分のBGAは3分かかる。vCPU秒あたり$0.000020、メモリのGiB秒あたり$0.0000025、ディスクのGB秒あたり$0.00000007なので、`standard-2` での3分は約$0.006になる。Workers Paidプランに含まれる分を引く前の額である。10 MBを超える動画、変換の途中で止まるprepareジョブ、iOSのSafariは試していない。

ラウドネスの測定は Player が担う。Player は再生前に AUTO play のミックスを OfflineAudioContext で描画し、自前の BS.1770 メーター（`runtime/loudness-meter.ts`、[ADR 0045](./adr/0045-own-loudness-meter.ja.md)）で integrated loudness と true peak を測り、目標 −18 LUFS・true peak 上限・最大ブーストからゲインを決める（[音量の正規化](./loudness-normalization.ja.md)）。この測定器はブラウザ専用であり、Container の FFmpeg `ebur128` で測った値とは一致しない。

そのため v0 の Registry は次のとおりとする。

- Registry はゲインを決めない。載せるのは測定値（integrated loudness、true peak）だけで、ゲインは再生側のポリシーで決める。
- `presentation.loudness` は省略可能。Player と同じ描画（`@be-music/chart-audio-renderer` 等の Node 版ミックス）と同じメーターを Container で動かせ、同じ fixture で Player と許容差内に一致することをテストで示せた場合だけ載せる。`algorithm` にメーターとミックスの版を書く。
- Player は `algorithm` が自分の測定器と一致するときだけ値を使い、そうでなければ従来どおり自分で測る。
- Bemuse 書き出しの `replaygain` は Bemuse の再生式（音量 `10^((gain + 4) / 20)`、[Bemuse 実装仕様](./bemuse-spec.ja.md)）で解釈される。Bemuse の公式ツールがどの基準でこの値を出すかを確認してから算出方法を決める（§13 の未確定事項）。決まるまでは省略する。
- 解析不能は省略と理由表示。音声変換の成功だけでBGA互換を主張しない。

#### 5.3.3 SoundFont

`.bmd` 譜面のシンセ音は、`#SOUNDFONT` が指定する SoundFont で合成する。Player はそのファイルを譜面のフォルダーで探し、なければ既定の音源を使う（[ADR 0057](./adr/0057-bmd-synthesis.ja.md)）。`derivatives` の許諾があれば、prepare ジョブは配信する譜面が指定する音源を、譜面が鳴らす部分だけを残して、Be-Music の既定の音源と同じ方法で圧縮する。`soundfont-sfe-vorbis-0` は、サンプルを libvorbis の quality 5 で Ogg Vorbis にした SFe バンクに書き換える。どちらも `@be-music/audio-synth/ffmpeg` の `compressSoundBankWithFFmpeg` を、`soundFontVorbisFFmpegArgs` の FFmpeg 引数で実行する。

- scan は、`.bmd` 譜面の音色定義がそれぞれ音源で何を鳴らすかを記録する（`ScanChart.soundFontNotes`）。記録するのは音色、音の高さ、ベロシティで、`P48 B16 N65 V70` のように音色定義の形で書く。ゲート、パン、カーブ、CC は鳴り方を変えるだけで、どのサンプルが鳴るかは変えない。変換では、その音源を指定するすべての譜面が鳴らす部分を残す。中身が同じ別のパスを指定する譜面の分も含める。
- 変換では、サンプルを圧縮する前に、どの音も鳴らさないプリセット、インストゥルメントのゾーン、サンプルを取り除く。音のプリセットは、シンセがその音に選ぶプリセットとする。音源にないバンクやプログラムを指定した音では、シンセが代わりに選ぶプリセットになる。プリセットには、そのプリセットで鳴らす音の高さとベロシティを範囲に含むゾーンを残す。取り除いた結果、どれかの音が選ぶプリセットが変わる場合は、音源を削らずにそのまま使う。GeneralUser GS（32 MB）を 9 音分に削ると PCM で 0.75 MB になり、どの音も削る前と同じサンプル列で鳴る。
- scan の結果にこの記録がない譜面が指定する音源は、削らずにそのまま使う。`#MIDIFILE` を持つ譜面がこれにあたる。MIDI ファイルは、音源のどの音色も使う可能性がある。
- すでに圧縮されたサンプル（SF3 や SFe の Vorbis ストリーム）は再圧縮しない。サンプルレートのないサンプル、2 フレーム未満のサンプル、libvorbis が受け付けないサンプルもそのまま残す。INFO チャンク（著作権表示やコメントを含む）など、バンクのほかのチャンクは読んだとおりに書き出す。
- 変換は動画用の Container で動かす。Node が `container/compress-soundfont.ts` の bundle（`pnpm run build:container`）を実行し、サンプルごとに FFmpeg を起動する。Durable Object は動画と同じく音源を R2 から Container へ、できたバンクを R2 へストリームで送るので、音源が Worker のメモリに載ることはない。
- ブラウザ向け profile は、できたバンクを譜面が指定するパスで配信する。Player はそれを譜面自身の音源として読む。シンセは拡張子ではなく中身で SFe と判断する。ダウンロード向け profile はアップロードされたファイルのままにする。KaleidBeat が SFe を読めるかはわかっていないからである。
- 512 MiB を超える音源（Container は音源、サンプル、書き出すバンクをインスタンスの 6 GiB に載せる）、変換に失敗した音源、変換しても小さくならない音源（SF3 など）は、そのまま配信する。結果はほかの変換と同じく、レシピと元ファイルの SHA-256 で `derived_files` に記録する。削った音源は、元ファイルの SHA-256 と残した音から求めた SHA-256（`soundFontConversionKey`）で記録する。同じ音源でも別の音を鳴らす下書きでは、改めて変換するためである。結果は自身の SHA-256 の blob として保存する。
- SoundFont もほかのアセットと同じく、権利は作者の宣言に含まれる。Registry が音源について独自の表示を加えることはない。

#### 5.3.4 プレビュー

譜面の `presentation.preview` は、`#PREVIEW`（bmson では `preview_music`）が指定するファイルである。ドラフトにそのファイルがある場合に限る。配信する譜面にこれがないものがあれば、manifest 自体に `presentation.preview` を載せ、カタログではその譜面のプレビューとして扱う。中身は、配信するほかの譜面が指定するプレビューのうち最初のものとする。どの譜面にも指定がなく、`derivatives` の許諾があれば、prepare ジョブが生成する。`preview-ogg-0` は、譜面を音声ごとレンダリングし、そのうち30秒をOgg Vorbis（libvorbis の quality 4、44.1 kHz ステレオ）にする。

- レンダリングする譜面は、音声がすべて解決できたものから1つ選ぶ（`previewSource`）。`#RANDOM` のない譜面を優先し、その中でノーツ数が最も多い譜面を選ぶ。同数ならパスの順で決める。ドラフト内の SoundFont を指定しない `.bmd` 譜面は最後に回す。Container は Player の既定の音源を持たず、取得するためのネットワークもないからである。同じ理由で、プレビューには `#MIDIFILE` を入れない。
- `@be-music/chart-audio-renderer` が、すべてのノーツを叩いたものとして譜面全体をレンダリングする。`#RANDOM` と `#SWITCH` は最初の分岐を選ぶので、同じファイルからは同じ曲になる。レンダラーがデコードできない形式の音声は、先に FFmpeg でデコードする。FFmpeg でも読めない音声は無音にする。
- プレビューは小節線から始める。続く30秒のエネルギーが最大になる小節線を選び、差が2%以内のものがほかにあれば、そのうち最も早いものにする。フェードインは20ミリ秒、フェードアウトは3秒とする。30秒以下の曲は、曲全体をプレビューにする。
- 譜面が音声を指定していない場合、譜面と音声の合計が512 MiBを超える場合、圧縮音声が合計128 MiBを超える場合は生成しない。Container は圧縮音声をすべてデコードし、インスタンスの6 GiBに載せるからである。最後の音が30分より後に始まる場合、シンセ音を鳴らすのに音源がない場合、結果が無音（ピークが −60 dBFS 未満）の場合も生成しない。
- 生成は動画用の Container で動かす。Node が `container/render-preview.ts` の bundle（`pnpm run build:container`）を実行する。Durable Object は、譜面と音声を R2 から1つの入力にまとめてストリームで送り、できたプレビューをストリームで受け取る。入力の先頭には、パスとサイズの一覧を置く（`src/convert/preview-input.ts`）。Node は切り出した30秒の PCM をパイプで FFmpeg に渡し、FFmpeg がエンコードする。
- Be-Music Play は、プレビューをブラウザでデコードする。Vorbis の音の先頭が欠けるブラウザ（§5.3.1）では、自前の libvorbis を使う。Ogg Vorbis をまったくデコードできないブラウザでは再生されない。
- 結果は、レシピと、譜面と音声のパスと SHA-256 から求めた SHA-256（`previewConversionKey`）で `derived_files` に記録する。同じファイルをもう一度準備しても、レンダリングはやり直さない。レンダリングできなかった譜面も記録する。
- プレビューを生成できなくても、リリースの準備は失敗にしない。Container の呼び出しが3回続けて失敗するか、20分を超えても終わらなければ、プレビューなしで準備を進める。このときは何も記録しないので、次の準備でもう一度試す。
- 差分にはプレビューを生成しない。本体の BMS と一緒にプレイするからである。このレシピより前に公開したリリースの manifest は変わらず、生成したプレビューは付かない。
- 開始位置を選ぶこと、draft のページで試聴すること、Bemuse 向けの書き出し（§6.2）に含めることは、まだ実装していない。

### 5.4 ジョブ実行と再試行

prepare は次の手順で進む。各手順の進め方は下の規則のとおり。

```mermaid
flowchart TD
  load["設定とスキャンのレポートを読み<br/>manifest を先に組む"] --> read["原本を 1 回だけ読む<br/>blob に保存、CRC-32"]
  load --> convert["Container で変換<br/>FFmpeg、16 ファイルずつ"]
  read --> convert
  read --> bundles["profile ごとに bundle を作る"]
  convert --> bundles
  bundles --> original["元の ZIP<br/>目録だけ保存"]
  bundles --> compact["コンパクト ZIP<br/>目録だけ保存"]
  bundles --> bemuse["Bemuse 形式"]
  original --> release["staging を手放す<br/>セッションを blob に切り替え"]
  compact --> release
  bemuse --> release
  release --> manifest["manifest を保存<br/>PREPARING から READY へ"]
```

- Workflowはscan、prepare、catalog refreshなどを独立jobとして開始。jobIdをinstance IDと関連付ける。巨大データはR2で渡す。
- Containerへ短いstart/status/cancel RPCを発行。処理はcheckpoint単位で再実行可能にする。ジョブ状態をD1/R2に永続化し、Containerのローカルディスクやプロセスを唯一の状態保管場所にしない。
- Container停止・timeout後は新規インスタンスで未完了工程を再実行する。最大再試行3回（指数backoff）、入力不正等は再試行しない。cancelは最終公開CASにも反映。
- 入力と関係のない失敗（Workerの停止、D1の過負荷、Containerを確保できない、Containerがまだrecipeを知らない）で試行を使い切ったjobは、失敗にせず先送りする。試行回数を戻してqueuedのまま`retry_at`を1、5、15、30分後、以降は60分ごとに設定し、`MAX_JOB_DEFERRALS`（24）回、およそ1日先送りしてから失敗にする。その間draftの状態は変えず、prepareは枠を使わない（§9.3）。draftのページには次に実行する時刻を表示し、再試行するとすぐに実行する。sweepは時刻を過ぎた`retry_at`を消す。prepareは空き枠があるときだけ消す。handlerが例外を投げたときは、leaseが切れるのを待たずにその試行を失敗にする。
- ツールチェーンとrecipeIdを固定する。成果物はSHA-256で識別し、同一job内で再試行しても二重公開しない。再エンコードがバイト単位で決定的であることは仮定しない。
- D1とWorkflow開始の間の障害はoutbox/reconcilerで回復する。Queueを使用する場合はat-least-onceを前提とする。
- jobは時間の大半をR2の応答待ちに使うので、R2の呼び出しは複数同時に進め、回数を減らす。job自身が同時に進めるR2の呼び出しは、1回の呼び出し（invocation）が応答ヘッダーを待てる接続数と同じ6件までとする（`R2_CONCURRENCY`）。WebとBemuseの変換では入力を先読みする。読んでから結果が出るまでの入力を、`CONVERSIONS_IN_FLIGHT`件、合計`CONVERSION_BYTES_IN_FLIGHT`までメモリに持ち、変換インスタンスが空いたときに次のバッチがそろっているようにする。
- 音声と画像はまとめて変換する。FFmpegはキー音1個を数ミリ秒で変換するが、起動にはその何倍もかかる。そこで1つのプロセスに最大`BATCH_SOURCES`個（合計`BATCH_BYTES`まで）のファイルを渡し、各ファイルに必要なrecipeをすべて適用する。処理量はバイト数に比例するので、`BATCH_BYTES`は2 MiBとする。短いキー音は16個ずつまとまり、1 MBほどのBMPは、ロスレスWebPへの変換に1/4 vCPUで何秒もかかるため、ほぼ1枚ずつになる。FFmpegの1回の実行に許す時間は、ファイル1つにつき`CONVERSION_TIMEOUT_MS`で、それを超えた実行は止める。インスタンスがContainerを要求したとき、割り当てられるContainerがない（no container instance）というエラーが返ることがある。Containerはそのあとで起動してくる。プレビュー環境では、デプロイから10分間、16台の半分が待機中と表示されているあいだもこのエラーが出た。そのバッチはContainerのあるインスタンスに回し、割り当てられなかったインスタンスは`CONVERTER_REST_MS`だけ休ませてから再び使う。休む時間は失敗のたびに倍にし、上限は`CONVERTER_REST_MAX_MS`とする。どのバッチも`CONVERTER_WAIT_MS`のあいだ終わらなかったときにだけ、変換を失敗にする。デプロイ前のコードで動いていて新しいrecipeを知らないインスタンス（`No such recipe`というエラーになる。デプロイの1分後に見られた）も、Containerが起動しなかったインスタンス（`The Container did not start`というエラーになる。後述のDurable Objectスケジューリングポリシーで使う）も、同じように休ませる。デプロイでrecipeがなくなると、その前に始まったjobは失敗し、prepareをやり直す必要がある。入力は1つのtarにまとめてContainerに送り、出力も1つのtarで受け取るので、コマンドはファイルとrecipeの組ごとの5回から、バッチごとの3回に減る。インスタンスは一度に1バッチを変換し、その間に届いた呼び出しが次のバッチになる。バッチが埋まるのを待つことはない。FFmpegが失敗したときは、バッチを半分に分けてやり直し、FFmpegが受け付けない出力1つまで絞り込む。そのファイルだけを変換せずに残す（`conversion-failed`）。
- prepareが保存したファイルは、1ファイルずつ取りに行かず、メモリかbundleから読む。ZIPとBemuse向けの書き出しはdraftの全ファイルをもう一度使うが、BMSのファイルは大半が小さい。動画を含まないprofileのbundleを先に作り、小さいファイルはメモリか、それを収めたbundleから取り出す。bundleなら1回のリクエストで数百ファイルが手に入る。原本のZIP、圧縮版のZIP、Bemuse向けの書き出しは、動画の変換中に同時に作る。変換結果のCRC-32は変換時に計算しておくので、圧縮版のZIPはそのためにファイルを読み直さない。
- scanがprepareをキューに入れたときは、同じWorkflowインスタンスが次のステップとしてprepareを実行する（連続で最大`MAX_CHAINED_JOBS`件）。prepareは新しいインスタンスの起動を待たない。試行が失敗したjobも同じように再実行し、Cronのsweepを待たない。再実行の前には10秒待ち、失敗のたびに待ち時間を倍にする。scanは、アップロード時にSHA-256がわかっているファイルではその値を使い、譜面だけを読む。upload bundleは中のファイルのハッシュを計算し（§5.1）、1パートで届くアップロードはR2に渡すときに計算する。複数パートのファイルはscanが計算する。
- 小さいR2の呼び出しは中継（`BlobRelayObject`、`src/storage/relay.ts`）に分散する。Durable Objectの呼び出しは別のinvocationで、それぞれが6本の接続を持つ。そこでjobは、`RELAY_INSTANCES`個の中継にバッチを渡す。中継は、アップロードされたファイルを最大`RELAY_BATCH_ITEMS`個までblobにコピーしてそのバイト列を返すか、同じ数の変換結果を保存するか、保存済みオブジェクト`RELAY_BATCH_KEYS`個のサイズを返す。`RELAY_FILE_MAX_BYTES`を超えるファイル、bundle、ZIPはjob自身が扱う。バインディングがなければ、jobがすべての呼び出しを自分で行う。
- 公開時には、リリースのblobがすべて保存されているかを、中継を通して、または`R2_CONCURRENCY`件ずつ同時に確かめる。prepareが自分で行う公開（§3.1）では確かめない。そのジョブが直前に保存したblobだからである。
- 動画の変換は、1秒後に最初の確認をし、その後は間隔を5秒まで延ばしながら確認する（`videoPollDelayMs`）。短い動画を、変換にかかる時間より長く待たないためである。
- prepareでは、アップロードされたファイルを1回だけ読む。読み取ったバイト列を変換に使う。小さな素材と変換結果はプロファイルが確定するまで試行ごとに一時保存し、個別ファイルかバンドルへの参照を書き込んでから一時コピーを消す。小さい原本はbundleの順に読み、bundleの最後のファイルが届いた時点で原本のbundleを保存する。原本を配るprofileは、そのbundleをそのまま使う。すべての原本をそのまま配るprofileがない場合（`originalDownload` なしでderivativesあり）、変換したファイルを配るprofileでは、レシピの対象になる最初のファイル（拡張子がWAV・FLAC・BMP）以降でbundleの区切りが変わる。そこで原本のbundleは、そのファイルより前で閉じるものだけを作る。それ以外を作っても、どのリリースからも参照されないblobになるためである。それ以外の小さいファイルと変換結果はbundle用にメモリに残し（`BUNDLE_CACHE_BYTES`）、bundleでは収まらなかった分だけを読み直す。動画は最初に保存し、ほかのファイルの保存と変換と並行して変換する。
- すべてのファイルをblobとして保存し終えたら、prepareはstagingのコピーを手放す。inventoryの各アップロードセッションを、そのSHA-256のblobを指すセッション（`source = 'blob'`。申告したファイルと同じ、§5.1）に変え、stagingのオブジェクトを削除する。以後、そのdraftのスキャンとprepareはblobからファイルを読む。セッションを変えてからオブジェクトを削除するので、途中で止まっても、残るのは誰も読まないstagingのコピーだけで、draftのほかのstagingと一緒に削除される（§9.3）。
- prepareは原本を保存するときに各ファイルのCRC-32も計算する。そのため原本のZIPは、ZIPのSHA-256を計算するために各ファイルを1回だけ読み、目録だけを保存する（§4.4）。この読み込みでは、1ファイルずつ順に読まず、次の小さいファイルを先に読み始めておく（`R2_CONCURRENCY`）。
- デプロイしても、実行中のWorkflowインスタンスは開始時のバージョンのまま動く。Cloudflareの文書に記載がないので、2026-12-28に、Containerを使わない別のWorkerで試した:
  - 12個のインスタンスを開始し、約35秒後に新しいバージョンをデプロイした。内訳は、2分と8分のステップ、2分のsleep、Durable Objectの呼び出しである。12個ともエラーなしで終わり、デプロイ後に始まったステップも古いバージョンで動いた。したがって、マイグレーションはこうしたjobでも成り立つようにする。
  - Durable Objectは、短い呼び出しの合間に新しいバージョンへ切り替わった。実行中だった呼び出しは、8分間、古いバージョンのまま動いた。ただし、これを前提にしない。Cloudflareは、[デプロイから5分たっても](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)処理中のオブジェクトをリセットすることがある。
  - デプロイでContainerがいつ入れ替わるかは、applicationの[スケジューリングポリシー](https://developers.cloudflare.com/containers/configuration/scheduling-policy/)で決まる。どの環境も、変換にはDurable Objectポリシーのapplicationを使う。Cloudflareの既定のポリシーは非推奨になった。そのapplicationは、切り替えを戻せるように、削除するまで残す（[運用手順](./registry-operations.ja.md) §2.4）。
    - 既定のポリシー: イメージかインスタンスの設定が変わると、CloudflareがContainerを入れ替える。イメージはデプロイのたびにビルドし直し、Dockerfileを変えていなくてもdigestが変わったことがあるので、どのデプロイでも入れ替わる可能性がある。入れ替わるContainerはSIGTERMを受け取り、停止まで[最長15分](https://developers.cloudflare.com/containers/configuration/rollouts/)の猶予がある。これは試していない。
    - Durable Objectポリシー: Durable ObjectがContainerを起動するときにイメージとインスタンスの大きさを指定し、実行中のContainerをCloudflareが入れ替えることはない。起動時には、recipeが指定するtoolchainのハッシュもラベルとして付ける。Durable Objectは、ラベルの違うContainerを見つけると破棄し、現在のイメージで起動し直す。そのため、新しいjobが記録するtoolchainは、実際に変換に使うものと一致する。破棄で途切れた変換は、原本を送り直してやり直す。イメージのそれ以外の変更は、仕事がなくなってContainerが停止し、次に起動したときに反映される（`src/convert/scheduled-container.ts`）。2026-12-29に試した。プレビューでは、動画用の実行中のContainer 2つが、イメージの変わるデプロイのあとも動き続け、仕事のない時間が上限に達すると停止した。ラベルの違うContainerの入れ替えは、`cf dev`でだけ試した。
- prepareは1回のWorker呼び出し（Workflowの1ステップ）で動き、1,000ファイルのBMSならR2、D1、変換インスタンスの呼び出しが数千回になる。既定のサブリクエスト上限ではこうしたprepareが途中で止まったので、Workerの上限を引き上げる（`limits.subrequests`）。
- 2026-12-10にMiniflareでR2の呼び出しごとに20 msの遅延を加えて測った結果:
  - upload bundleで送ったキー音600個とBMP 20枚のdraftは、scanが17.4秒から0.8秒に縮んだ。並行読み込みで3.2秒になり、残りはアップロード時に計算したSHA-256による（§5.1）。prepareは82秒から18秒に縮んだ。
  - 1,199ファイル（473 MiB。WAV 1,194個、WMV 1本、譜面4つ）の実際のBMSは、prepareが224秒から38秒に、R2の呼び出しが12,070回から3,754回に減った。このうち、各ファイルを1回だけ読むようにした変更で64秒から38秒になった。原本のbundleを読み込みと同時に作る変更で、bundleの作成は14秒から0.8秒になり、400 MBの読み直しがなくなった。ただし、移動するバイト数で速さが決まるMiniflareでは、保存の時間がその分延びて、全体は変わらなかった。
- 2026-12-11に同じ方法で、ただし実際の時計を使って測った結果（テスト用の時計では、ファイルごとにleaseの更新と進捗の書き込みが起きていた）。対象は、キー音600個、BMP 20枚、譜面4つのdraftで、すべての利用を許可した（両方のZIPとBemuse向けの書き出しを含む）:
  - prepareは26.8秒から4.5秒に縮んだ。保存したファイルの読み直しは3,746回から25回になり、残る2,509回の呼び出しのうち2,466回を中継が受け持った。遅延を加えなくても4.1秒かかるので、残りはR2の待ち時間ではなくMiniflare自体の処理時間である。中継がなければ10.9秒かかる。
  - 公開は632件の確認にかかる時間が16.0秒から0.5秒に縮んだ。prepareが公開するときは確認そのものがない。
  - 同じファイルを1つずつアップロードした場合のscanは、2.8秒から0.12秒に縮み、upload bundleの場合と同じになった。R2の呼び出しは625回から5回に減った。
  - 変換用のイメージ（amd64、エミュレーション）で、265 KBのキー音40個をOpusとVorbisに変換する時間は、ファイルとrecipeの組ごとにプロセスを起動すると27.6秒、8個ずつのバッチでは8.1秒だった。出力のサイズは同じで、違いはOggのストリームのシリアル番号だけである。
  - ローカルの開発サーバー（`cf dev`: workerd、中継のDurable Object、変換用のContainer、amd64はエミュレーション）では、0.4秒のキー音600個のdraft（すべての利用を許可）のprepareが116秒から25秒に縮み、公開は0.1秒だった。バッチが8個だと30秒、16個だと25秒、32個だと24秒だったので、`BATCH_SOURCES`は16とした。同時に進んだR2の呼び出しは、1回のinvocationの中では6件まで、中継全体では31件だった。1パートのアップロードが`DigestStream`で計算したSHA-256は、ファイルのSHA-256と一致した。この環境では25秒のうち23秒が変換で、マシンの6コアを使い切っているため、残りはインスタンス数で決まる。そこで変換は最大16インスタンスで動かす。`basic`インスタンスは1つあたり1/4 vCPUで、CPUは使った分だけ課金される。各Containerを`basic`と同じ1/4コアに制限すると、同じdraftのprepareは16インスタンスで36秒、8インスタンスで55秒だった。
  - プレビュー環境（デプロイ済み、2026-12-11）では、同じ種類のキー音600個のdraftで、scanが2.4〜2.8秒、prepareが17.8〜22.0秒、限定公開での公開が1.4〜1.6秒だった。どれもリクエストからdraftの状態が変わるまでの時間である。scanとprepareのうち約1秒は、Workflowインスタンスの起動にかかる。
  - 画像を含むdraft（キー音300個とBMP 192枚。640×480が12枚、残りは256×256。54 MiB。`-quality 90` だった以前のWebPレシピ）では、プレビュー環境でscanが1.6秒、prepareが27.3秒（うち変換が18秒）、公開が1.0秒だった。生成した画像での1回の計測である。より重いdraft（ファイル数は同じで、BMPの半分が640×480、すべて粒状ノイズ入り。113 MiB）では、scanが2.6秒と4.5秒、prepareが58.6秒と68.8秒（うち変換が46秒）、公開が1.6秒と1.4秒だった。`web-webp-0`では、同じdraftでscanが2.2秒、prepareが43.4秒（うち変換が25秒、bundleが4秒、archiveが12秒）、公開が1.1秒だった（1回の計測）。`web-webp-0`を入れたデプロイの1分後に始めた計測では、1回目の試行が27秒で失敗し、2回目の試行で成功した。全体で64.6秒かかった。`web-webp-0`では、BMP 192枚とキー音312個のdraft（50 MiB）のprepareに4分50秒かかった。

## 6. Bemuse Music Server互換

### 6.1 互換範囲

Importer: Player（`@be-music/app-play`）はすでに `index.json` の `songs[]`、`assets/metadata.json`、`.bemuse` チャンクを読み、Cache Storage に保持している（[Bemuse 実装仕様](./bemuse-spec.ja.md)、`bemuse-server.ts`、`services/bemuse-servers.ts`）。単曲の `bemuse-song.json` も入力にできる。v0 ではこれを拡張し、[Bemuse 実装仕様](./bemuse-spec.ja.md) のチェックリストに残る未完了項目を埋める。新しい Importer を別に作らない。Exporter: 自サービスの公開リリースから同形式を生成する。Bemuseの現行Song Workshop方式を優先。legacy Music Serverの既定ファイル配置はfixtureで確認後に追加する。未知フィールドを無視しつつ、必須フィールド・URL・サイズ・ハッシュを検証する。

公式カタログは楽曲メタデータと譜面一覧を展開した `songs` 配列を持つ。`path` は楽曲のベースURLとして取り扱う。単曲manifestは実際のmanifest URLを基準に相対URLを解決する。`path` とmanifest URLの優先順位やlegacy既定パスはBemuse本体の対象commitで確認し、fixtureに固定する。

Bemuse公式文書では通常BGA、#RANK、#TOTAL等に制限がある。5K/7K等の確認済みモードだけを公開対象とし、DP/PMS/特殊LN/bmson/LRX等は実機テストで対応を確認するまで自動的に互換扱いしない。KaleidBeat の `.bmc` と `.bmd` は出さない。Bemuse はどちらの拡張子も読まず、`.bmd` のためのシンセも持たない。混在distributionでは対応譜面だけをBemuseへ出す。非対応理由を作者に表示する。

### 6.2 配信構造

```text
registry.be-music.app/bemuse/index.json
registry.be-music.app/bemuse/artists/{id}/index.json
registry.be-music.app/bemuse/teams/{id}/index.json
registry.be-music.app/bemuse/packages/{id}/index.json
{USER_CONTENT_ORIGIN}/releases/{releaseId}/bemuse/
  bemuse-song.json
  hyper.bms
  assets/metadata.json
  assets/ogg.0.{md5-8}.bemuse
```

チャンク名は公式 packer と同じ `<group>.<seq>.<payload MD5 先頭8桁>.bemuse`、asset index は既定の `assets/metadata.json` に置き、`bemusepack_url` を省略しても読めるようにする。preview（既定名 `_bemuse_preview.mp3` に置くか `preview_url` で指す）と BGA は、書き出しにまだ含めていない。カタログJSONは `registry.be-music.app`、ファイルは `USER_CONTENT_ORIGIN` から配信する。

`GET /bemuse/index.json` は公開中の最新互換リリースのみを返す。アーティスト・チーム別は当該発行主体の最新公開互換リリース、Package別は最新Editionの収録リリース（選択譜面のみ）のうち現在公開・収録許諾・Bemuse互換の全条件を満たすものを返す。Package Editionを変えずに停止を反映する。Bemuseでは購読のアカウント同期は提供せず、カタログURLを共有する。nativeとBemuseで選択譜面が異なる場合は理由を表示する。unlistedは単曲URLと、所有者自身のunlisted Packageのカタログだけに載せる（§3.4）。`songOfTheDayEnabled=false`。カタログの`id`は安定したdistributionの識別子、`path`はrevision別配信base URL（末尾スラッシュ）。同じTrackの外部差分distributionを含める場合はカタログid衝突を避ける。

```json
{
  "songOfTheDayEnabled": false,
  "songs": [
    {
      "id": "example-distribution",
      "path": "https://usercontent.be-music.app/releases/EXAMPLE/bemuse/",
      "title": "Example",
      "artist": "Example Artist",
      "genre": "TECHNO",
      "bpm": 150,
      "charts": [
        {
          "md5": "0123456789abcdef0123456789abcdef",
          "info": {
            "title": "Example",
            "artist": "Example Artist",
            "genre": "TECHNO",
            "subtitles": [],
            "subartists": [],
            "difficulty": 3,
            "level": 8
          },
          "noteCount": 750,
          "bpm": { "init": 150, "min": 150, "median": 150, "max": 150 },
          "duration": 120,
          "scratch": true,
          "keys": "7K",
          "file": "hyper.bms"
        }
      ]
    }
  ]
}
```

上記は構造説明用の合成データであり、実際にプレイ可能なfixtureではない。実際の譜面MD5、BPM median、ノート数、durationはBemuse互換アルゴリズムで計算する。`duration` は秒、nativeはms。`replaygain` は §5.3 で算出方法が決まるまで出力しない。preview_url/video_url/video_offset/readme等は生成・検証済みの場合のみ含める。video_offsetは Bemuse では「動画を譜面の何秒目から再生するか」であり（[Bemuse 実装仕様](./bemuse-spec.ja.md)）、符号の扱いは対象ソースで確認する。

### 6.3 .bemuse バイナリ

既存の [Bemuse 実装仕様](./bemuse-spec.ja.md) と Player の読み込み実装（`packages/app-play/src/bemuse-server.ts`）に従う。公式文書と公式コードが食い違う点は、同文書の「Differences between primary sources and adoption rules」の採用規則を使う。

- 先頭10バイトはASCII `BEMUSEPACK`、次の4バイトは UInt32LE の `metadataLength`。その後 `metadataLength` バイトのメタデータ領域、続いて音源データ（payload）を連結する。
- 読み込み: payload は `14 + metadataLength` から始まる。`metadataLength` を 0 と仮定しない（公式コードはこの値を読む）。
- 書き出し: 公式ツールの現行出力と同じく、メタデータ領域を空（`metadataLength = 0`）にする。
- `metadata.json.files[].ref` は `[chunkIndex, start, end]`。start・end は payload 先頭からの相対位置で、`[start, end)`。
- `refs[].path` は metadata.json 基準の相対URL、`hash` は payload の MD5（小文字16進）。Player は一致したチャンクだけをキャッシュするので、ヘッダーを含めて計算すると既存の Player がキャッシュしなくなる。`size`（チャンクファイル全体のバイト長）は、公式 packer と同じく書き出さない。読み込み側は任意項目として扱う。
- チャンクの上限は公式 packer の `max` と同じ 1,474,560 バイト。素材はサイズの降順に詰める。1素材が上限を超える場合は素材を途中で分割せず単独chunkにする。
- ファイル名はBemuseの実際のresolver（小文字化した名前の対応表、`SamplesLoader` の拡張子代替）に従う。変換による同名衝突を検出し、元のキー音を取り違えない。

```ts
// decode example; validate header, metadataLength, size, MD5 and ranges first
const payloadOffset = 14 + metadataLength;
const sample = chunk.subarray(payloadOffset + start, payloadOffset + end);
```

Exporterの派生譜面を生成する必要がある場合、そのMD5は配信した派生バイト列に対する値とする。元BMSのMD5を偽装しない。chart fingerprint は BGA・音源を含まないため、派生譜面と原本で一致しうる。Scoreboard の記録は chart fingerprint でまとまるが、ファイルハッシュは別に扱う。

### 6.4 URL・外部連携

単曲: `https://bemuse.ninja/?server=` + `encodeURIComponent(bemuseSongManifestURL)`

カタログ: `https://bemuse.ninja/?server=` + `encodeURIComponent(catalogURL)`

公開ファイルのHTTPS、匿名GET/HEAD、CORS `Access-Control-Allow-Origin: *`（credentialなし）、適切なContent-Typeを提供する。Bemuse本体はブラウザから外部サーバへ直接アクセスするので、Registry と `USER_CONTENT_ORIGIN` は CORS を必ず返す。サインインせずに読める API とファイルはすべてこのヘッダーを返し（`http/public-read.ts` の `publicRead` で宣言する）、エラーと、回数制限による 429 も例外にしない。ヘッダーのない応答は、ブラウザが通信の失敗として扱うためである。サインインした作者だけに見せる応答には付けない。Registry は外部サーバの制限をサーバ側proxyで回避しない。Be-Music Play が CORS 非対応の外部 Bemuse サーバを読むときは、既存の `/__url-load-proxy` を引き続き使ってよい（Player の既存機能であり、Registry の配信とは別）。外部サーバ登録はv0ではユーザー個人の参照（Options の設定ドキュメント）に留め、レジストリへ再配信する場合は許諾と原本提供が必要。外部importerがダウンロードする素材は信頼せずサイズ・URL・ハッシュを確認する。

## 7. Registry HTTP API v0

既存の認証を使う。Registry は Accounts の OIDC クライアント（`@be-music/service-auth-client`）として、作者画面にはホスト限定のサービスセッションを、Player からの API 呼び出しには Registry を audience とする Accounts のアクセストークンを受け付ける（Scoreboard と同じ方式）。API は Scoreboard と同じく Hono と valibot で定義し、OpenAPI 3.1（生成した `openapi.json`、Scalar のリファレンス）と型付きクライアントを用意する。次の表は主なルートで、すべてのルートは `GET /v0/openapi.json` にある。JSON応答はUTF-8。公開APIは匿名取得可、更新APIは認証・所有権検査必須。Cookie認証の場合はCSRF対策（正確な Origin の照合）を行う。すべての更新操作に監査イベントを残す。

| Method         | Path                                                                                                  | 用途                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET            | `/v0/releases/:id`                                                                                    | リリースのマニフェスト参照と、現在配信できる原本 ZIP の情報。公開後に追加された ZIP も含む                                                                                |
| GET            | `/v0/artists?q=&cursor=` / `/v0/artists/:id`                                                          | 作家検索・プロフィール（表示名・handle・avatar は Accounts の公開プロフィール）                                                                                           |
| GET/PATCH      | `/v0/me/artist`                                                                                       | 自分のアーティスト取得・Registry固有項目の編集（冪等作成）                                                                                                                |
| GET            | `/v0/teams?q=&cursor=` / `/v0/teams/:id`                                                              | チーム検索・公開情報                                                                                                                                                      |
| POST/PATCH     | `/v0/teams` / `/v0/teams/:id`                                                                         | チーム作成・設定                                                                                                                                                          |
| GET/POST       | `/v0/teams/:id/invitations`                                                                           | 招待一覧・招待発行                                                                                                                                                        |
| POST           | `/v0/invitations/:id/accept`                                                                          | 招待承認                                                                                                                                                                  |
| GET            | `/v0/teams/:id/members`                                                                               | 権限に応じたメンバー一覧                                                                                                                                                  |
| PATCH/DELETE   | `/v0/teams/:id/members/:accountId`                                                                    | ロール変更・脱退/除名（`accountId` は OIDC の `sub`）                                                                                                                     |
| GET            | `/v0/packages?q=&cursor=` / `/v0/packages/:id`                                                        | 作品集検索・詳細                                                                                                                                                          |
| POST           | `/v0/packages`                                                                                        | Package作成（ownerPublisherId必須）                                                                                                                                       |
| PATCH          | `/v0/packages/:id/draft`                                                                              | メタデータ・順序付き収録リスト編集（If-Match）                                                                                                                            |
| POST           | `/v0/packages/:id/publish` / `/v0/packages/:id/yank`                                                  | Edition公開・Package停止                                                                                                                                                  |
| GET            | `/v0/packages/:id/editions/:revision`                                                                 | 公開Edition情報（現在の配信許可を適用）                                                                                                                                   |
| GET/PUT/DELETE | `/v0/releases/:id/package-grants` / `/v0/releases/:id/package-grants/:packageId`（または `public`）   | 収録許諾管理（発行者限定）。`public` はすべての公開Packageを許可する                                                                                                      |
| GET            | `/v0/catalogs/:type/:id?cursor=`                                                                      | native購読用カタログ（artist/team/package/track/chart）                                                                                                                   |
| GET            | `/v0/me/subscriptions`                                                                                | サインイン中のAccountの購読一覧                                                                                                                                           |
| PUT/DELETE     | `/v0/me/subscriptions/:type/:id`                                                                      | 購読登録・解除（冪等）                                                                                                                                                    |
| GET            | `/v0/me/library/contains?type=&id=`                                                                   | 対象がサインイン中のAccountのライブラリにある理由（どの購読によるか）                                                                                                     |
| GET            | `/bemuse/artists/:id/index.json` / `/bemuse/teams/:id/index.json` / `/bemuse/packages/:id/index.json` | 主体・PackageごとのBemuse互換カタログ                                                                                                                                     |
| GET            | `/v0/tracks?q=&cursor=&limit=`                                                                        | 公開楽曲をタイトル・作者・ジャンルで検索                                                                                                                                  |
| GET            | `/v0/tracks/:trackId`                                                                                 | 公開楽曲詳細、利用可能なdistributionと譜面                                                                                                                                |
| GET            | `/v0/discover/new?cursor=&limit=&snapshotId=`                                                         | 新しい公開リリースをカタログのエントリーとして新しい順に返す。プレイヤーの「Registry を探す」フォルダ用                                                                   |
| GET            | `/v0/discover/packages?cursor=&limit=&snapshotId=`                                                    | 公開パッケージを新しい順に、それぞれのカタログ URL 付きで返す。同じフォルダ用                                                                                             |
| POST           | `/tracks/:trackId/add-on-policy`                                                                      | 作者画面で差分の受付方法を設定する（`closed` / `approval` / `open`）                                                                                                      |
| POST           | `/drafts/:id/add-on-policy`                                                                           | 公開済みの登録の楽曲で差分の受付方法を設定する。未公開の登録は設定（`addOnPolicy`）に持ち、公開時に楽曲へ反映する                                                         |
| POST           | `/tracks/:trackId/add-ons/:draftId/review`                                                            | 作者画面で準備済みの差分を承認するか見送る                                                                                                                                |
| GET            | `/v0/courses?q=&cursor=` / `/v0/courses/:id`                                                          | コース検索・詳細（kind、stages、course fingerprint）                                                                                                                      |
| POST/PATCH     | `/v0/courses` / `/v0/courses/:id/draft`                                                               | コース作成・下書き編集（If-Match）                                                                                                                                        |
| POST           | `/v0/chart-identities`                                                                                | Registry にない譜面ファイル（multipart の `files`、32 個まで）を特定し、sha256、md5、chart fingerprint を返して記録する。ファイルは残さない                               |
| POST           | `/v0/courses/:id/publish` / `/v0/courses/:id/yank`                                                    | 新しい revision の公開・停止                                                                                                                                              |
| GET            | `/v0/courses/:id/export?format=lr2crs\|beatoraja`                                                     | コースの書き出し                                                                                                                                                          |
| GET            | `/v0/tables?q=&cursor=` / `/v0/tables/:id`                                                            | 難易度表検索・詳細                                                                                                                                                        |
| POST/PATCH     | `/v0/tables` / `/v0/tables/:id/draft`                                                                 | 難易度表作成・下書き編集（If-Match）                                                                                                                                      |
| POST           | `/v0/tables/:id/publish` / `/v0/tables/:id/yank`                                                      | 新しい revision の公開・停止                                                                                                                                              |
| GET            | `/tables/:slug/` / `/tables/:slug/header.json` / `/tables/:slug/data.json`                            | 難易度表の公開形式                                                                                                                                                        |
| GET            | `/v0/me/summary`                                                                                      | Dashboard の要約（glance）向けの、サインイン中のアカウントの集計                                                                                                          |
| GET            | `/v0/distributions/:distributionId`                                                                   | 最新公開版・公開履歴                                                                                                                                                      |
| GET            | `/v0/distributions/:distributionId/releases/:revision/manifest`                                       | 不変のnative manifest                                                                                                                                                     |
| GET            | `/v0/releases/:releaseId/manifest`                                                                    | リリース IDだけで同じmanifestを返す（リンクとBe-Music Playの埋め込み用）                                                                                                  |
| GET            | `/v0/charts/resolve?fingerprint=...`                                                                  | chart fingerprint から配信候補を検索（コース・Scoreboard からの参照）                                                                                                     |
| GET            | `/v0/charts/resolve?sha256=...`                                                                       | 譜面原本ハッシュから配信候補を検索                                                                                                                                        |
| GET            | `/v0/charts/resolve?md5=...`                                                                          | LR2等との互換検索                                                                                                                                                         |
| GET            | `/v0/pages/resolve?path=...`                                                                          | アーティスト・チーム・Package・コース・難易度表の公開ページのパスから、その対象の種類・ID・名前を返す（貼り付けたページURL用）                                            |
| POST           | `/v0/drafts`                                                                                          | 新規登録・既存distributionの更新下書き（publisherId必須、更新時は所有主体一致）。同じPublisherのpackageIdを任意で指定すると、公開時にリリースをそのPackageのdraftに加える |
| GET            | `/v0/drafts`                                                                                          | 自分の下書きの一覧（新しい順）。`?archived=true` はアーカイブしたものだけを返す                                                                                           |
| GET            | `/v0/drafts/:id`                                                                                      | 下書きと状態・最新ジョブ                                                                                                                                                  |
| PATCH          | `/v0/drafts/:id`                                                                                      | メタデータ・許諾・対象譜面・変換設定                                                                                                                                      |
| PUT/DELETE     | `/v0/drafts/:id/archive`                                                                              | アーカイブ・元に戻す（冪等、204）                                                                                                                                         |
| POST           | `/v0/drafts/:id/uploads`                                                                              | multipartセッション作成                                                                                                                                                   |
| GET            | `/v0/uploads/:id`                                                                                     | 有効期限、アップロード済みパート                                                                                                                                          |
| PUT            | `/v0/uploads/:id/parts/:number`                                                                       | パート送信、ETag応答                                                                                                                                                      |
| POST           | `/v0/uploads/:id/complete`                                                                            | パート一覧確定                                                                                                                                                            |
| DELETE         | `/v0/uploads/:id`                                                                                     | 中止・multipart abort                                                                                                                                                     |
| POST           | `/v0/drafts/:id/inventory/commit`                                                                     | 全アップロード完了後にinventoryを確定し、scan開始                                                                                                                         |
| GET            | `/v0/drafts/:id/scan-report`                                                                          | 解析結果、警告・エラー                                                                                                                                                    |
| POST           | `/v0/drafts/:id/prepare`                                                                              | 変換・配信準備の開始                                                                                                                                                      |
| GET            | `/v0/jobs/:id`                                                                                        | 状態、進捗、再試行可否                                                                                                                                                    |
| POST           | `/v0/jobs/:id/cancel`                                                                                 | 中止要求                                                                                                                                                                  |
| POST           | `/v0/jobs/:id/retry`                                                                                  | 失敗・中止したジョブの再試行、先送りしたジョブの即時実行                                                                                                                  |
| POST           | `/v0/drafts/:id/previews`                                                                             | 認証済みテストプレイセッション発行                                                                                                                                        |
| POST           | `/v0/drafts/:id/publish`                                                                              | 検証済みリリースを公開                                                                                                                                                    |
| POST           | `/v0/releases/:id/yank`                                                                               | 公開停止（最新版の自動巻き戻しなし）                                                                                                                                      |
| PUT            | `/v0/{releases,packages,courses,tables}/:id/visibility`                                               | 公開後の公開範囲の変更。非公開にすることも、戻すこともできる（§3.3）                                                                                                      |
| POST           | `/v0/reports`                                                                                         | 権利侵害・不正登録等の通報                                                                                                                                                |
| GET            | `/bemuse/index.json`                                                                                  | 公開かつ互換判定済みの楽曲カタログ                                                                                                                                        |

`/v0/discover/new` と `/v0/discover/packages` は、`nextCursor` が null の最終ページを含め、各ページに公開一覧の世代を示す `snapshotId` を返します。新着と公開パッケージの世代は別々です。次のページを取得するときは、同じ一覧の `snapshotId` をそのまま `cursor` と一緒に送れます。世代やカーソルが古い場合は HTTP 409（`catalog-changed`）を返します。そのときは両パラメーターを省いて先頭ページから取得し直します。Play は取得し直す間も表示中の行を残します。取得したページの範囲から順に新しい一覧へ置き換え、なくなった行は消し、同じ行を二重には表示しません。最初はすぐに取得し直し、前に表示していた範囲を超えないうちにまた変わったときは、そのたびに待ち時間を延ばします。過去の世代は取得できません。

外部ソース（Bemuse サーバ・外部カタログのURL）の登録APIは設けない。Player の Options の設定ドキュメントに保存する（§3.5）。

アップロードのパート送信（`PUT /v0/uploads/:id/parts/:number`）は Registry Worker が直接受ける。将来別の Upload Worker に分ける場合も、パスと認可は変えない。

- POSTの作成・完了・inventory確定・prepare・publishには `Idempotency-Key` を必須とし、主体・操作・要求ハッシュに紐付ける。同一キーと異なる要求は409。PATCH/publishは `If-Match` またはdraft generationによる楽観ロック。処理開始は202とjobId、作成は201。
- 検索は安定したカーソル順（公開時刻＋ID）、limit初期50・最大100。非公開/停止/未審査を返さない。MD5の一致が複数あれば全候補を返す。chart fingerprint の一致も複数のリリースを返しうる（素材違い・再保存）。SHA-256を優先し、MD5や fingerprint だけで唯一の配信物と判断しない。
- 公開manifestのETagは実際のHTTP representationに対応させる。JCS digestを別フィールド/ヘッダーで提供する場合、raw responseの強いETagとは区別するかJCSをそのまま配信する。
- エラーは `application/problem+json`（RFC 9457）。`code`、`requestId`、必要に応じ`issues`（path、message）を付加。内部パスや秘密を返さない。400/401/403/404/409/410/411/413/415/416/422/428/429/503を使い分ける。アクセストークンが有効かどうかを Accounts に確かめられない間、アカウントの要るルートは 401 ではなく 503 `accounts-unavailable` を返し、ほかのルートは未ログインのときと同じ応答を返す。非公開リソースの存在を第三者に漏らさない。
- ハッシュ検索は配信可能な候補を返すものであり、難易度表のURLを勝手にクロールしたり、配信許可を推定したりしない。

### 7.1 公開カタログから譜面を取得する

`/v0/openapi.json` は公開読み取り API を記述する。カタログとマニフェストの各版の JSON Schema は `/schemas/` 以下で取得できる。Be-Music Play と Dashboard が読むそのほかの応答は、Registry が応答に使う型と照合する。読み手が使うフィールドの名前が変わると `app-play` の `registry-answers.test.ts` と `app-dashboard` の `registry-summary.test.ts` が失敗し、前者はプレーヤーが対象外のルートを呼んだときも失敗する。

次の例を `read-registry.mjs` に保存し、`node read-registry.mjs <カタログのURL>` で実行する。クライアントが対応する機能を `capabilities` に記載する。例では先頭ページの最初の譜面を使い、配信ファイルを取得して SHA-256 を照合する。原本 ZIP の URL はリリース詳細から確認する。

```js
const catalogURL = new URL(process.argv[2]);
const capabilities = new Set(['bms', 'bmson', 'event-bga', 'audio-opus', 'video-webm']);
const get = async (url, options) => {
  const response = await fetch(url, { credentials: 'omit', ...options });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response;
};

const firstPage = await get(catalogURL);
const catalog = await firstPage.json();
const entry = catalog.entries.find(({ charts }) => charts?.length > 0);
if (!entry) throw new Error('This page has no chart summaries');
const chart = entry.charts[0];
console.log(chart.title, chart.mode, chart.level);

const manifestURL = new URL(entry.manifestURL, firstPage.url);
const manifestResponse = await get(manifestURL);
const manifest = await manifestResponse.json();
const digest = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const canonical = (value) => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(',')}}`;
};
if (
  manifest.issuer !== catalog.issuer ||
  manifest.releaseId !== entry.releaseId ||
  (await digest(new TextEncoder().encode(canonical(manifest)))) !== entry.manifestDigest
)
  throw new Error('The manifest differs from the selected release');

const selected = manifest.charts.find(({ chartId }) => chartId === chart.chartId);
if (!selected || selected.sha256 !== chart.sha256) throw new Error('The catalog chart differs from the manifest');
const supported = manifest.profiles.filter(
  (profile) =>
    profile.chartIds.includes(selected.chartId) &&
    [
      ...selected.requiredCapabilities,
      ...(profile.chartCapabilities?.[selected.chartId] ?? profile.requiredCapabilities),
    ].every((capability) => capabilities.has(capability)),
);
const profile = supported.find(({ kind }) => kind === 'optimized') ?? supported[0];
if (!profile) throw new Error('No supported delivery profile');

const chartFile = manifest.sourceFiles.find(({ path }) => path === selected.sourcePath);
const fetchBlob = async ({ url, sha256, size }, base) => {
  const bytes = await (await get(new URL(url, base))).arrayBuffer();
  if (bytes.byteLength !== size || (await digest(bytes)) !== sha256) throw new Error('Blob verification failed');
  return bytes;
};
if (chart.presentation?.preview) await fetchBlob(chart.presentation.preview, firstPage.url);
await fetchBlob(chartFile, manifestResponse.url);

const needed = new Set(selected.assetRefs);
const files = profile.assets.filter(({ sourcePath }) => needed.has(sourcePath));
for (const file of files) {
  if (file.blob) {
    await fetchBlob(file.blob, manifestResponse.url);
    continue;
  }
  const slice = file.bundleSlice;
  const bundle = profile.bundles.find(({ id }) => id === slice.bundleId);
  const end = slice.offset + slice.length;
  const response = await get(new URL(bundle.blob.url, manifestResponse.url), {
    headers: { Range: `bytes=${slice.offset}-${end - 1}` },
  });
  const body = await response.arrayBuffer();
  const bytes = response.status === 206 ? body : body.slice(slice.offset, end);
  if (bytes.byteLength !== slice.length || (await digest(bytes)) !== slice.sha256) {
    throw new Error('Bundle slice verification failed');
  }
}

const detail = await (await get(new URL(`/v0/releases/${entry.releaseId}`, manifestResponse.url))).json();
console.log('Original ZIP:', detail.originalArchive?.url ?? 'unavailable');
```

購読クライアントは先頭ページの `ETag` を保存し、次回は `If-None-Match` を付けて同じ URL を取得する。`304` なら保存済みのカタログ全体を再利用する。`200` なら `nextCursor` をたどり、全ページの取得後に置き換える。途中で `409` が返れば先頭からやり直す。リリースが公開停止になった場合、詳細 API と配信は `410` を返す。

## 8. D1 データモデルと整合性

Registry は自分の D1（`registry` / `registry-preview`）と R2 を持つ（[サービスと環境](./services.ja.md) の Storage ownership に追記する）。アカウントとプロフィールは Accounts の D1 にあり、別データベースなので外部キーは張れない。アカウントは OIDC の `sub`（列名 `account_sub`）で参照し、存在と状態はトークン検証時と整合性監査で確かめる。表示名・handle・avatar は複製せず、必要なら Scoreboard と同じく読み取り用の射影として持つ（[ADR 0009](./adr/0009-accounts-profiles.ja.md)）。以下は論理テーブル。スキーマは drizzle で定義し、マイグレーションは `scripts/cloudflare/d1-migrate.ts` で適用する。アーティストとチームは共通の publishersを参照する。UUID v7はTEXT、サイズ/時刻はINTEGER、JSONはTEXTとして検証後に保存する。FK、UNIQUE、CHECK、インデックスをマイグレーションで定義する。生の SQL が返す行の型はスキーマから導く（`db/rows.ts` の `Row` と `Cell`）。読んでいる列の改名、削除、null の許容は、クエリーのコンパイルエラーになる。スキーマがマイグレーション後のデータベースと一致することは `db/schema.test.ts` で確かめる。

| テーブル                       | 主な列・制約                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| publishers                     | id, kind (artist/team), slug, display_name, status; UNIQUE(kind,slug)。artist の display_name は Accounts からの射影                                                                       |
| artists                        | publisher_id PK/FK, account_sub NOT NULL UNIQUE, bio, links_json                                                                                                                           |
| teams                          | publisher_id PK/FK, created_by_account_sub, created_at                                                                                                                                     |
| team_members                   | team_id FK, account_sub, role (owner/admin/editor), joined_at; UNIQUE(team_id,account_sub)                                                                                                 |
| team_invitations               | id, team_id, invitee_account_sub, role, token_hash, expires_at, status                                                                                                                     |
| packages                       | id, owner_publisher_id, slug, title, description, visibility, state, current_edition_id, next_revision; UNIQUE(slug)                                                                       |
| package_editions               | id, package_id, revision, title, digest, published_at; UNIQUE(package_id,revision)                                                                                                         |
| package_entries                | edition_id, release_id, position, selected_chart_ids_json (nullable); UNIQUE(edition_id,release_id), UNIQUE(edition_id,position)                                                           |
| package_drafts                 | package_id PK, generation, metadata_json, updated_by_account_sub                                                                                                                           |
| package_draft_entries          | package_id, release_id, position, selected_chart_ids_json (nullable); UNIQUE(package_id,release_id)                                                                                        |
| subscriptions                  | account_sub, target_kind, target_id, created_at; UNIQUE(account_sub,target_kind,target_id)                                                                                                 |
| subscription_revisions         | account_sub, target_kind, target_id, revision; composite PK(account_sub,target_kind,target_id)                                                                                             |
| tracks                         | id, publisher_id, title, artist, genre, add_on_policy (closed/approval/open), chartset_id (nullable, Scoreboard の chartset への参考), chartset_checked_at, created_at                     |
| distributions                  | id, track_id, publisher_id, next_revision, current_release_id                                                                                                                              |
| charts                         | id, track_id, owner_publisher_id, logical_label                                                                                                                                            |
| chart_revisions                | id, chart_id, sha256, md5, chart_fingerprint, format, metadata_json; UNIQUE(chart_id,sha256)                                                                                               |
| chart_identities               | sha256 PK, md5, chart_fingerprint, format, title, artist, identified_by_account_sub, created_at, outdated; INDEX(md5)                                                                      |
| drafts                         | id, publisher_id, distribution_id, package_id, add_on_release_id, add_on_review_generation, add_on_review, created_by_account_sub, generation, state, config_json, updated_at, archived_at |
| rights_declarations            | id, draft_id, publisher_id, account_sub, role, uses_json, source_url, terms_version, declared_at                                                                                           |
| releases                       | id, distribution_id, revision, manifest_key, manifest_digest, state, visibility, rights_json, published_at; UNIQUE(distribution_id,revision)                                               |
| release_charts                 | release_id, chart_revision_id; composite PK                                                                                                                                                |
| blobs                          | sha256 PK, size, r2_key, created_at                                                                                                                                                        |
| release_blobs                  | release_id, sha256, role; composite PK（roleを含む）                                                                                                                                       |
| derived_files                  | recipe_id, source_sha256, sha256, size, kept, toolchain; composite PK(recipe_id,source_sha256)                                                                                             |
| upload_sessions                | id, draft_id, r2_key, upload_id, expected_size, state, expires_at, source（`staging`、申告したファイルは `blob`、§5.1）; フォルダ入力はfile path別session                                  |
| upload_inventory               | draft_id, generation, path, session_id, expected_size; UNIQUE(draft_id,generation,path)                                                                                                    |
| release_package_grants         | release_id, scope (public_packages/specific_package), package_id（public_packages では空）, granted_by_account_sub, revoked_at; composite PK(release_id,scope,package_id)                  |
| catalog_generations            | target_kind, target_id, generation, snapshot_key, updated_at; composite PK(target_kind,target_id)                                                                                          |
| discovery_generations          | feed PK, token                                                                                                                                                                             |
| upload_parts                   | session_id, part_number, etag, size; composite PK                                                                                                                                          |
| jobs                           | id, draft_id, generation, kind, state, attempts, workflow_id, report_key, progress_json, lease_until, retry_at, deferrals                                                                  |
| outbox                         | id, event_type, payload_json, status, next_attempt_at                                                                                                                                      |
| courses                        | id, owner_publisher_id, slug, kind (grade/expert/nonstop), state, visibility, current_revision_id, next_revision; UNIQUE(slug)                                                             |
| course_revisions               | id, course_id, revision, course_fingerprint, definition_json, published_at; UNIQUE(course_id,revision)                                                                                     |
| course_drafts                  | course_id PK, generation, definition_json, updated_by_account_sub                                                                                                                          |
| difficulty_tables              | id, owner_publisher_id, slug, name, symbol, state, visibility, current_revision_id, next_revision; UNIQUE(slug)                                                                            |
| difficulty_table_revisions     | id, table_id, revision, header_key, data_key, digest, published_at; UNIQUE(table_id,revision)                                                                                              |
| difficulty_table_drafts        | table_id PK, generation, metadata_json, updated_by_account_sub                                                                                                                             |
| difficulty_table_draft_entries | table_id, position, md5, sha256, chart_fingerprint, level, title, artist, url, url_diff, comment, release_id (nullable); UNIQUE(table_id,position)                                         |
| idempotency_keys               | actor_sub, operation, key, request_digest, result_json, expires_at                                                                                                                         |
| reports                        | id, release_id, reporter_sub (nullable), category, status, evidence_key                                                                                                                    |
| audit_events                   | id, actor_sub, action, target_id, request_id, created_at, detail_json                                                                                                                      |
| registry_settings              | key PK, value_json, updated_at, updated_by_sub                                                                                                                                             |

外部ソースのテーブルは持たない（§3.5）。

追加整合性: Publisher kindとアーティスト/チームのサブタイプの一致、停止中のPublisherのリリースをどの一覧にも出さないこと（どの一覧も`catalogs/build.ts`の`listedRelease`だけを条件に使う）、最後のチーム ownerの保護、Package Edition公開時のgeneration CAS・収録リリースの公開状態と収録許諾チェックを原子的に実施。subscriptionsは対象種別とIDの存在・公開可否を検査する。D1の多態FKはアプリ側検証・整合性監査を併用。Package公開・収録許諾変更・リリース停止/更新・リリースやパッケージの公開範囲変更・Publisherの改名・発行主体の停止時は関連カタログのgenerationを更新しoutboxを発行。Publisherの新しい表示名とそのイベント（`publisher.renamed`）は1つのbatchで保存し（`publishers/names.ts`）、そのPublisherの名前を載せるネイティブカタログはすべて追従する。購読ごとの楽曲複製は行わない。

インデックス: subscriptions(account_sub,target_kind), team_members(account_sub), distributions(publisher_id), package_entries(release_id), packages(owner_publisher_id), release_package_grants(release_id), chart_revisions(sha256), chart_revisions(md5), chart_revisions(chart_fingerprint), course_revisions(course_fingerprint), difficulty_table_draft_entries(release_id), リリース(distribution_id,state,revision), tracks(publisher_id), jobs(state,lease_until), outbox(status,next_attempt_at)。各公開一覧は正規化した検索列（`search_text`）を持ち、trigram トークナイザの FTS5 テーブル（`tracks_search`、`packages_search`、`courses_search`、`difficulty_tables_search`）で索引する。索引はトリガーで同期する。3 文字以上の検索は索引を引き、それより短い検索は列に LIKE をかける。どちらも文中のどこにでも一致する（[ADR 0056](./adr/0056-registry-fts5-trigram-search.ja.md)）。これらのテーブルを作り直すマイグレーションはトリガーも作り直す。D1 の `export` は仮想テーブルに対応しない（バックアップは Time Travel を使う）。巨大なマニフェスト・解析結果・ログはR2に保管し、D1には参照のみ保持。

公開処理は、全成果物がR2に存在し、対象draft generationと許諾が一致することを確認してから、D1の原子的batchまたは同等のCASでリリース状態・current_release_id・outboxを更新する。D1の条件付き更新が0件でも後続SQLが実行されることを考慮し、全更新に同じ条件を適用するか失敗時ロールバックする実装にする。条件付きの変更と、それに伴うもの（監査イベント、outbox イベント、開始するジョブ、続けて行う変更）は、`runChange`（`db/change.ts`）で 1 組として実行する。`changes()` を調べるのはここだけで、この組の前後に置く文はそれぞれ自分の条件を持つ。R2とD1の分散トランザクションは仮定しない。公開前のR2オブジェクトは外部から取得不可とし、孤立物はGC対象とする。認可と停止判定には古いread replicaを使わない。

```mermaid
flowchart TD
  start["prepare 直後の自動公開<br/>またはオーナーの送信"] --> check["状態、generation、<br/>権利、権限を確認"]
  check --> artifacts["R2 の成果物を確認<br/>prepare が公開するときは省く"]
  artifacts --> batch["D1 の 1 つの batch<br/>Release、release_blobs、Package の許諾"]
  batch --> outbox["outbox の release.published<br/>カタログは後で再生成"]
```

状態遷移:

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> UPLOADING
  UPLOADING --> UPLOADED: inventory committed
  UPLOADING --> DRAFT: upload aborted
  UPLOADED --> SCANNING
  SCANNING --> NEEDS_FIX
  NEEDS_FIX --> UPLOADING: files replaced
  SCANNING --> SCANNED
  SCANNED --> PREPARING
  READY --> PREPARING: prepare again
  PREPARING --> READY
  PREPARING --> FAILED
  SCANNING --> FAILED
  UPLOADED --> CANCELLED: cancel
  SCANNING --> CANCELLED: cancel
  PREPARING --> CANCELLED: cancel
  FAILED --> SCANNING: retry scan
  FAILED --> PREPARING: retry prepare
  CANCELLED --> SCANNING: retry scan
  CANCELLED --> PREPARING: retry prepare
  FAILED --> SCANNED: settings changed after a preparation
  CANCELLED --> SCANNED: settings changed after a preparation
  READY --> SCANNED: settings changed
  READY --> PUBLISHED: submitted registration or publish
  PUBLISHED --> YANKED: takedown
```

編集でgenerationを進め、古いジョブがREADYやPUBLISHEDに変更できないようにする。ファイルを変えると、ジョブが使っていない下書きは UPLOADING に、ファイルがなくなれば DRAFT に戻る。CANCELLED はジョブの中止を表し、下書きと既存の成果物は残す。公開後の変更は新しいdraft/releaseで行い、公開版は上書きしない。停止時は明示的な再公開審査なしに同一リリースを復活させない。最新公開版が停止された場合のlatestは空または明示的に選択された別版とする。

## 9. Cloudflare 配信・運用

### 9.1 Bindingと環境

- 構成は既存サービスに合わせ、パッケージごとの `cloudflare.config.ts`（`cf/config`）で定義し `cf deploy` / `cf deploy --mode preview` でデプロイする。ホストは `serviceHosts`（`scripts/cloudflare/env.ts`）から導き、`SERVICE_NAMES` に `registry` を加える。アカウントIDは `cloudflareAccountId()` で固定する。
- Registry Worker（`registry` / `registry-preview`）: D1 `DB`、R2 `STAGING`/`ARTIFACTS`、Workflow binding、Accounts への Service Binding `ACCOUNTS`（Scoreboard と同様、issuer へは公開網ではなく binding で届く）、`AUTH_ISSUER`、`PUBLIC_ORIGIN`、`OIDC_CLIENT_ID`、`API_AUDIENCE`、`USER_CONTENT_ORIGIN`、`SESSION_SECRET`。compatibility flag は既存と同じく `nodejs_compat` と `global_fetch_strictly_public`。Worker placement は D1 の近くに置く（`WORKER_PLACEMENT_REGION`）。
- 配信用のホスト（`USER_CONTENT_ORIGIN`）: Registry の Worker が配信のルートだけで応答する（§4.6）。公開状態とrelease/blob関連はリクエストごとに D1 で確認し、サーバー側のキャッシュは持たない。bucketのr2.devと直接公開custom domainは無効化し、権限制御を迂回させない。Accounts の cookie はこのホストに届かない。テストプレイセッションは Registry が発行した短命トークンで検査する。
- Container: Linux amd64、固定digestのimage、非root、ネットワークなし、公開HTTP入口なし。Durable Objectスケジューリングポリシー（§5.4）では、Cloudflareがユーザーに関係なくすべてのプロセスに[rootのcapability](https://developers.cloudflare.com/containers/api/durable-object-container/)を与えるので、非rootにしても権限は制限されない。隔離はContainerそのものによるもので、ネットワークも認証情報も持たせない。`registry-converter-object`（`basic`、最大16インスタンス）は音声と画像を変換し、データはDurable ObjectがRPCで渡す。`registry-video-converter-object`（`standard-2`、最大2インスタンス）は動画を変換する。そのDurable Object（`VIDEO_CONVERTER`）が、原本をR2からContainerへ、結果をContainerからR2へストリームで流すので、Container自身は認証情報を持たない（§5.3.2）。`registry-converter`と`registry-video-converter`は、同じ2つを既定のポリシーで作ったもので、変換には使わない。
- 環境は既存と同じ production（`main` から）と preview（`devel` から）の2つ。データは環境間で共有しない。CIで依存・compatibility date・Container image/FFmpeg versionを固定。D1 migration、binding検証、smoke test、段階デプロイ、rollback手順を用意する。
- preview のホストは Cloudflare Access の後ろにある（[サービスと環境](./services.ja.md) §2.1）。Bemuse 本体（`bemuse.ninja`）や beatoraja での実機試験（AC-09、AC-27、AC-35）は Access を通れないため、次のパスだけを Access から外す。外すのは匿名の GET / HEAD で読む公開データだけで、作者画面・API の更新・テストプレイセッションの発行には Registry のセッションかアクセストークンが要り、それを得られるのは Access を通れる人だけである。preview に置くのは許諾済みのテスト用 fixture だけとし、`X-Robots-Tag: noindex` を付ける。Be-Music Play が読むパスも含め、Access から外すパスの一覧は [サービスと環境](./services.ja.md) §2.1 にある。
  - preview の `USER_CONTENT_ORIGIN` のホスト全体（公開リリースのファイル。Delivery Worker が公開状態を検査する）
  - `registry.preview.be-music.app` の `/bemuse/*`（Bemuse カタログ）と `/tables/*`（難易度表）。難易度表の作者ページ（`/tables/{id}/edit` とそのフォーム）も同じ接頭辞の下にあり、上のセッションで守る
  - 同じホストの `/v0/*`（API。リクエストごとに自分で認可する）と `/preview/*`（下書きの署名付きプレビューリンク）。Be-Music Play が自身のオリジンから読む
- version preview URL や workers.dev で Access を迂回させない。
- 中継（`BLOB_RELAY`、Durable Objectの`BlobRelayObject`）: Containerも状態も持たず、Workerの2つのbucketだけを使う（§5.4）。
- Workflowsはjob状態と参照だけを返す。バイナリはR2へ置く。Containerのsleep/restart、Workflow再実行、Workerのメモリ上限を前提に設計する。

### 9.2 配信と停止

公開アセットはreleaseId付きURLを使い、対象リリースの可視性と当該blobへの参照を検証してからキャッシュを読む。R2のRange GETで部分取得、HEAD、Content-Length、ETag、206/416を実装。CORSは公開アセットのみ `*`（credentialsなし）。認証応答・エラー・private previewは共有キャッシュに保存しない。

Delivery Worker はリリースのファイルを次の順に配信する。

```mermaid
flowchart TD
  request["GET /releases/:releaseId/files/:sha256"] --> servable{"リリースを配信できるか"}
  servable -->|停止済み| gone[410]
  servable -->|できる| listed{"release_blobs にあり<br/>許諾されているか"}
  listed -->|いいえ| missing[404]
  listed -->|ZIP| zip["目録から組み立てる<br/>archives/{sha256}.json と blob"]
  listed -->|ほかのファイル| blob["blobs/{sha256} を返す<br/>Range 対応"]
```

カタログは公開中かつBemuse対応のリリースのみから生成する。unlistedは含めない。ただし、unlisted Packageのカタログには所有者自身のunlistedリリースを含める（§3.4）。アーティスト・チーム・Package別も同じ公開条件を適用する。公開変更時はoutboxで再生成し、定期reconcileも行う。公開状態はリクエストごとに確認し、停止済みリリースのURLはすぐに拒否する。CDNの前段自動キャッシュがWorkerを迂回しないことを確認する。クライアントがすでに取得したデータの回収は保証できない。停止の迅速性を重視する初期版はクライアント向け長期immutable cacheを使わず、短いTTL（60 秒）を採用する。

### 9.3 初期上限（プロダクト上の提案値。Cloudflareの上限ではない）

| 項目                 | 初期値                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 圧縮済みアップロード | 512 MiB/distribution                                                                                                      |
| 展開後合計           | 2 GiB/distribution                                                                                                        |
| ファイル数           | 10,000/distribution                                                                                                       |
| 単一ファイル         | 512 MiB                                                                                                                   |
| 譜面数               | 200/distribution                                                                                                          |
| 圧縮率               | 検査しない。ZIP（512 MiB まで）はブラウザが展開し、展開後のファイルに上の上限を適用                                       |
| 同時prepare          | 全体で4、publisherごとに2（運用設定）。空いた枠はpublisherを順に回る                                                      |
| 未完了upload         | 24時間でabort                                                                                                             |
| 未公開staging        | 作者の番になってから7日（下記）。アップロードされたファイルは、prepareがblobとして保存した時点でstagingから消える（§5.4） |
| manifest             | 8 MiB                                                                                                                     |

未公開stagingの7日は、作者が操作する番のときだけ数える。作者が待つしかない下書きは、定期清掃の対象にしない。

- 送信済みで、準備の順番を待つ登録
- 準備済みで、本体のBMSのPublisherがまだ審査していない差分。または、モデレーターが本体のBMSを審査のため保留している差分（作者自身が審査できる差分は、誰も待っていない）
- 準備済みで、Registryがこれから自動で公開する登録
- 準備済みで、チームのメンバーが送信し、ownerかadminによる公開を待つ登録
- 受付の停止中は、次の操作が断られるすべての下書き（準備済みのもの以外）

待つ理由がなくなると、作者にはそこから改めて7日ある。差分の見送り、楽曲の差分受付の停止、本体のBMSの取り下げ、受付の再開など、下書き自体を書き換えない出来事でも同じである。毎時の清掃が、待っている下書きを最後に見つけた時刻を `drafts.waited_at` に記録する。待てる期間に上限はない。

大容量の実データで測定し、設定可能にする。Containerの一時ディスクは展開物・変換物・原本の合計ピークを見積もり、初期8 GB以上を候補にする。実際のアカウントで選択できるinstance type/カスタムサイズ、料金、同時起動数を確認して決定する。クォータ・同時実行数・予算警報を実装し、異常時に新規ジョブ受付を停止できるようにする。Workerはアーカイブ全体をarrayBufferにしない。

### 9.3.1 blob と ZIP 目録の回収候補

モデレーターが `GET /v0/admin/gc/report` を呼ぶと、D1 と R2 を読み取り専用で集計する。定期実行の GC とは独立しており、削除処理も削除を有効にする引数もない。[運用手順](./registry-operations.ja.md#51-回収候補の集計)を参照。

準備済みの manifest は、現在の `schemaVersion` のものだけを読み、全体の形も検証する。別のバージョンで準備したドラフトは、準備をやり直すまでプレビューも公開もできない。集計と移行は、そうした manifest があると処理を止める。何を参照しているか分からないためである。

モデレーター用の `POST /v0/admin/storage/migrate` は、旧 ZIP とバンドルに含まれる個別ファイルを SHA-256 で照合する。既定は読み取り専用。受付停止中に `apply: true` を指定すると、検証済みの ZIP を目録に、個別ファイルをバンドル内の範囲参照に置き換える。[運用手順 §5.2](./registry-operations.ja.md#52-既存データの移行)を参照。

```mermaid
flowchart TD
  R[全リリース] --> M[マニフェスト]
  D[未公開の登録] --> M
  R --> L[配信記録]
  D --> S[完了済みの申告]
  M --> Z[ZIP 目録または旧 ZIP]
  L --> Z
  M --> F[原本と配信ファイル]
  L --> F
  S --> F
  Z --> F
  F --> B[参照先のバンドル]
```

- 非公開、保留中、取り下げ済みを含む全リリースについて、公開時とメタデータ更新後のマニフェストを読む。URL のない原本も残す。不変の manifest に書かれていない ZIP は `release_blobs` からたどる。旧形式の ZIP と目録が両方あるときは両方残す。
- アーカイブした登録も含め、未公開の各下書きについて現世代で最後に成功した準備のマニフェストと、完了済みの `source='blob'` セッションを保護する。変換キャッシュの記録だけでは保持しない。
- ZIP 目録の各ファイルと、個別ファイルが参照するバンドルも残す。先に `blobs/` のメタデータから参照先を集め、もう一度一覧を取得して各オブジェクトを 1 回ずつ数える。これで参照元より前に並ぶバンドルも保護できる。

集計は推定値であり、D1 と R2 をまたぐスナップショットではない。今後削除を実装する際は、初めて参照がなくなった時刻を別途記録し、猶予期間後に再検査する。削除の直前に新しい参照が作られないように公開・申告・準備と排他制御し、処理中のリースと監査上の保全対象を守る。共有 blob に R2 の一律の有効期限を設定しない。

## 10. セキュリティ・権利・モデレーション

- ロールは §3.4 のアーティスト所有者、チーム owner/admin/editor、サービスのモデレーター（`MODERATOR_SUBS`）に従う。公開・停止・編集権限は既存認可と統合し、IDORを防止。管理者の特権操作には監査を残す。
- ZIP Slip、symlink/hardlink、ZIP bomb、重複パス、巨大メタデータ、整数overflow、破損ファイルを拒否。アーカイブはブラウザが展開し、Registryはアップロードされたすべてのファイルとパスを検査する。素材のデコードは隔離Container、非root、timeout、CPU/メモリ/ディスク制限付き。FFmpegはshell文字列連結ではなく引数配列で起動、ネットワークプロトコル・外部プレイリストを制限する。FFmpeg は GPL のコンポーネント（libx264 等）を含めてビルドしてよい。nonfree（再配布できないもの。`--enable-nonfree` が必要な libfdk-aac 等）は含めない。FFmpeg はサーバで実行するだけでバイナリを配布しないが、Container image を公開レジストリで配布する場合は GPL に従い対応するソースを入手できるようにする。リポジトリの Dockerfile はビルド手順であり、GPL のバイナリを含めない。Dockerfile は使うビルド済みバイナリ（リリース名、バージョン、種類）を指定し、アーカイブを固定した SHA-256 と照合する。変換ごとに、使ったビルドを manifest の `toolchain` に記録する。これでビルドを特定できるため、`./configure` の引数は別に記録しない。引数は `ffmpeg -version` で確認できる。
- Registry は任意外部URLをサーバで取得しない。Player の既存 `/__url-load-proxy` は対象外（§6.4）。Registry に将来proxyを実装する場合はSSRF対策、DNS再解決、redirect先再検査、内部/予約IP拒否、サイズ・時間制限が必須。
- README、title、artist、画像・メディアは信頼しない。MarkdownをsanitizeしHTML/scriptを禁止。SVG/HTMLを生の公開インライン資産として配信しない。`X-Content-Type-Options: nosniff` と適切なCSPを設定。ユーザー素材はサブドメイン `usercontent.be-music.app`（`USER_CONTENT_ORIGIN`）に置く。[サービスと環境](./services.ja.md) §4 は別の登録ドメインを求めていたため、[ADR 0048](./adr/0048-user-content-subdomain.ja.md) で次の条件に改める。
  - **実行させない:** HTML・SVG・XML 等のスクリプトを実行しうる形式は配信しない。全応答に `X-Content-Type-Options: nosniff` と `Content-Security-Policy: default-src 'none'; sandbox` を付ける。原本 ZIP 等のダウンロードは `Content-Disposition: attachment` で返す。
  - **cookie を守る:** Accounts を含む全サービスの cookie のうち、認証情報を持つものとサインインの処理に使うものを `__Host-` 付き（ホスト専用、`Domain` 属性なし）にし、サブドメインからの上書き（cookie tossing）を防ぐ。設定を覚えておくだけの cookie には付けなくてもよい。どの cookie が当たるかと理由は [ADR 0048](./adr/0048-user-content-subdomain.ja.md) にある。Delivery Worker は cookie を発行しない。各サービスの `__Host-be-music.session` は満たしている。Accounts（better-auth）の cookie も、cookie の接頭辞の設定で `__Host-` 付きにしている（`packages/app-dashboard/src/accounts/cookies.ts`）。
  - **Origin で守る:** 同じ site として扱われるので SameSite は CSRF 対策にならない。更新系の操作は従来どおり Origin の完全一致で守る（[ADR 0009](./adr/0009-accounts-profiles.ja.md)）。
  - **評判を守る:** マルウェア入りの原本が上がると `be-music.app` 全体が Safe Browsing 等で危険と判定されうる。原本アーカイブを scan でマルウェア検査し（SHOULD）、Google Search Console 等でドメインの警告を監視し、通報から即時停止できるようにする。
- 権利申告は原本配信、ブラウザ再生、トランスコード/プレビュー生成、Bemuse等第三者プレイヤー配信を区別する。差分作者は元の音源/BGAの再配布権を自動的に持たない。外部リンク参照と再ホストを区別する。権利申告の日時・規約版・主体を保存。
- 公開前に許諾確認、報告フォーム、管理者による即時停止、異議申立ての受付、監査を用意する（§10.1）。プライバシーと規約文面は運営者のレビューを必須とする。法的適合を本仕様だけで保証しない。
- アップロード、検索、通報、publishにレート制限。WAF/Turnstileは不正対策として必要に応じ採用し、アクセシビリティに配慮。シークレット・署名URL・個人情報・原本の内容をログに残さない。

### 10.1 規約と運用の方針

以下は方針の骨子であり、文面ではない。利用規約・プライバシーポリシー・権利申告の文面は運営者が作り、法務の確認を経てから公開を受け付ける。日本の情報流通プラットフォーム対処法（旧プロバイダ責任制限法）等の適用範囲も確認する。日数・件数は初期値で、運営者が設定で変えられる。

| 項目             | 方針                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 権利申告         | アップロードすると、その横にリンクした規約に同意したことになる。権利の宣言は、登録内容を送信したときに記録する。既定では、アップロードした人を作者本人とし、Web再生と変換を許可したものとする。下書きのページでは、別の立場（作者本人 / 権利者から許諾を得た配信者 / 差分作者）を選び、許可する利用（原本の配布、Web再生、変換・プレビュー生成、Bemuse 等第三者プレイヤーへの配信）を個別にチェックできる。規約は、すべてのファイルが自分の著作物か、権利者が再配布を許可しているものであることを求め、解析系BMS（商用の作品から抽出・変換した譜面、音声、画像）をアップロードするとアカウント停止の対象になることを示す。差分作者には元の音源・BGA の再配布権が自動では付かないことを示し、本体の配布元 URL を入力させる。申告の日時・規約の版・Account・Publisher を保存する |
| 公開審査         | 事後審査を基本とし、公開は即時に反映する。Publisher の初回公開、`open` 方式で他 Publisher の Track に付く差分、自動検査で警告が出たものは公開前に審査する。審査を通った Publisher は以後事後審査だけになる。guest アカウントは公開済みのリリースを遊べるが、下書きも公開もできない                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 通報             | 分類は権利侵害、マルウェア・壊れたファイル、不適切な内容、なりすまし、その他。権利侵害は権利者または代理人の氏名・連絡先・対象・権利の根拠を必須とする。どの分類でも、通報には guest でない Account でのサインインが必要。通報者の連絡先は作者へ自動では開示しない                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 対応と異議申立て | 権利侵害の通報は受付時に一時非公開にし、作者へ通知する（一次対応の目標は72時間以内）。作者は理由を添えて異議を申し立てられ、運営者が再公開か停止の継続かを判断する。侵害の確定が3件に達した Publisher は公開権限を停止する。停止したデータは異議申立てと監査のため180日保管してから削除する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 利用規約の骨子   | 運営者が受ける許諾は配信に必要な範囲（保存、変換、配信、サムネイル・プレビューの生成）に限り、権利は移転しない。禁止事項、アカウント停止の条件、免責、準拠法（日本法）と管轄を定める。公開停止しても既にダウンロードされたコピーは回収できないことを明記する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| プライバシー     | 収集する情報（Accounts が持つ情報、アップロード・操作のログ、通報内容）、IP アドレス等の保存期間、第三者への開示条件を定める。アカウント削除時、チームが所有する公開物は残し、個人アーティストの公開物は停止する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

権利侵害の通報でリリースが保留になっている間は、同じ作品を出し直せない。その配布には新しいリビジョンを公開できず、保留中のリリースと同じ譜面ファイル（SHA-256 が一致するもの。音声や画像の一致は問わない）を含む登録は、どの Publisher も公開できない。同じ配布の別のリリースや、同じ譜面ファイルを含むリリースを、非公開から限定公開へ、限定公開から公開へ広げることもできない。それ以外は止めない。ほかの作品は公開でき、対象のファイルもアップロード、スキャン、配信準備、試し再生まではできる。保留は通報の判断が出るまで続き、作者がリリースを取り下げても終わらない。API は `409 release-held` を返し、応答にもページにも、誰が何を通報したかは出さない。公開待ちの登録はそのまま待ち、通報が却下されると自動で公開される。取り下げになったときは、作者がもう一度送信する。

未実装: 公開前の審査、作者への通知、異議申立て、公開権限の停止、180 日後の削除。現在は、権利侵害の通報でリリースが保留になり、モデレーターが保留を解くか取り下げる（[運用ガイド](./registry-operations.ja.md)）。

## 11. テスト・受け入れ条件

| ID    | 受け入れ条件                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 | 作者はブラウザからZIPを登録し、全工程を追加ソフトなしで完了できる                                                                                                                                 |
| AC-02 | フォルダ選択対応ブラウザで同じ操作ができ、非対応時はZIP入力へ案内される                                                                                                                           |
| AC-03 | アップロードを途中中断して再開し、不足partのみ送信される                                                                                                                                          |
| AC-04 | 完了後にタブを閉じてもscan/prepareが継続し、再訪で状態を復元できる                                                                                                                                |
| AC-05 | CP932/UTF-8、BMS/BME/BML/PMS/bmson/LRXの原本ハッシュと chart fingerprint が既知fixtureと一致する（chart fingerprint は Player・Scoreboard と同じ値。対応範囲を記録）                              |
| AC-06 | 音源変換・パッケージ更新で原本譜面MD5/SHA-256と chart fingerprint が変化しない                                                                                                                    |
| AC-07 | RANDOM/LN/BGA/DPを含むfixtureでnativeの依存解決が正しく、未対応機能は明示される                                                                                                                   |
| AC-08 | 実際のBemuse単曲manifestとindex.jsonをBe-Music Playが読込・テストプレイできる（許諾済みfixture）                                                                                                  |
| AC-09 | Be-Music Registryが生成した単曲・カタログURLを未改修Bemuseで開き、対象譜面の音源再生まで成功する                                                                                                  |
| AC-10 | .bemuseのheader（`metadataLength`）、payload MD5、size、sliceが公式packerの出力と相互fixtureで一致し、既存の Player がチャンクをキャッシュできる                                                  |
| AC-11 | 未対応DP/BGA等がBemuseカタログに誤掲載されず理由を作者が確認できる                                                                                                                                |
| AC-12 | job/Workflow/Containerの停止、再実行、重複リクエストで二重公開や欠損公開が発生しない                                                                                                              |
| AC-13 | 別ユーザーのdraft、upload、job、previewを取得・編集できない                                                                                                                                       |
| AC-14 | ZIP Slip、bomb、不正URL、XSS、偽装MIME、破損bundle等が拒否される                                                                                                                                  |
| AC-15 | 公開停止後に検索・hash resolve・Bemuse catalogから除外され、配信URLの新規取得も拒否される（既取得コピーを除く）                                                                                   |
| AC-16 | 旧版は更新で改変されず、manifest digestとblob digestを再検証できる                                                                                                                                |
| AC-17 | ブラウザ互換表にChrome/Edge/Safari/Firefoxの試験バージョン、OS、結果が記録される                                                                                                                  |
| AC-18 | Cloudflare preview環境で512 MiB級入力、失敗再試行、Range配信、CORS、キャッシュ停止、メモリ/ディスク制限を検証する                                                                                 |
| AC-19 | Accountのアーティストは1つのみ。並行初回作成でも重複せず、Accounts で handle・表示名を変えても購読が維持され、アーティストページに反映される                                                      |
| AC-20 | チーム名義で直接登録・公開でき、editorは下書きのみ、退会した担当者はアクセス不可、所有物は残る                                                                                                    |
| AC-21 | チームがPackageを共同編集・公開でき、同一リリースを複数Packageで参照してもblobが増えない                                                                                                          |
| AC-22 | 収録先の権限と収録許諾を区別し、無許可の外部リリース追加・第三者リリース編集・最後のowner削除を拒否する                                                                                           |
| AC-23 | Package Editionは固定収録順・版を再現し、収録曲の最新版が出ても勝手に置換されず、停止/許諾撤回は反映される                                                                                        |
| AC-24 | 公開ページ・Player内検索・URL貼り付けで同じアーティスト・チーム・Packageを購読でき、ログイン復帰・冪等登録・端末同期・解除が動作する                                                              |
| AC-25 | アーティスト・チームへの新規公開やPackage新版がPlayerに再同期され、登録時は音源を一括取得せず、重複表示・履歴・別購読経由の楽曲を正しく扱う                                                       |
| AC-26 | 外部Bemuse/native URLの登録は Player が行い、Options の設定ドキュメントで端末間に同期され、不正URL/巨大JSONを拒否し、Registry は代理取得も再配信もしない                                          |
| AC-27 | アーティスト・チーム・PackageのBemuse URLを実Bemuseで試し、停止・収録選択・互換フィルタが機能する                                                                                                 |
| AC-28 | カタログのページング途中変更・ネットワーク失敗から回復でき、GETリンクだけでは購読されず、他Accountの購読を更新できない                                                                            |
| AC-29 | フォルダドロップで相対パスと全ファイルを保持し、個別アップロードの再開・inventory確定後の処理が成功する                                                                                           |
| AC-30 | 同じ原本から Registry の scan と Player が解決するアセット（大文字小文字・拡張子代替）が一致する                                                                                                  |
| AC-31 | `resolve?fingerprint=` が Scoreboard の chart fingerprint で公開中の配信候補を返し、停止済みを返さない                                                                                            |
| AC-32 | Track の差分の関連付け方式が `approval` なら所有者の承認まで関連付けられず、`open` なら申請と同時に関連付けられる                                                                                 |
| AC-33 | `presentation.loudness` を載せた場合、同じ fixture で Player の測定と許容差内に一致し、`algorithm` が違えば Player が自分で測る                                                                   |
| AC-34 | 公開したコースの course fingerprint が Scoreboard と一致し、書き出した `.lr2crs`・beatoraja JSON・難易度表 header の `course` を Be-Music Play の既存パーサが同じ `CourseDefinition` として読める |
| AC-35 | Registry の難易度表 URL を Be-Music Play と beatoraja が読め、非公開・unlisted・停止済みのリリースが掲載されず、全 entry に `md5` がある                                                          |
| AC-36 | Dashboard がサインイン中のアカウントの Registry の要約だけを表示し、Registry が応答しなくても Dashboard の表示が壊れない                                                                          |
| AC-37 | `usercontent.be-music.app` が HTML・SVG を配信せず、全応答に `nosniff` と `sandbox` の CSP が付き、ADR 0048 が求める cookie がすべて `__Host-` 付きである                                         |
| AC-38 | guest アカウントは公開できず、Publisher の初回公開は審査待ちになり、権利侵害の通報で対象が一時非公開になって作者に通知され、異議申立てから再公開できる                                            |

上の表は目標を示す。2026-12-28 にコードとテストに照らしたところ、次の基準にはまだ満たしていない部分がある。

| ID    | 足りないもの                                                                                                         |
| ----- | -------------------------------------------------------------------------------------------------------------------- |
| AC-05 | LRX ファイルは保管するだけでスキャンせず、譜面の fingerprint がない                                                  |
| AC-10 | packer のテストが確かめるのは、§6.3 の形式と、プレイヤーが読み戻せることである。公式 packer の出力とは比較していない |
| AC-17 | ブラウザ互換表がない                                                                                                 |
| AC-38 | 公開前の審査、作者への通知、異議申立てがない（§10.1）                                                                |

次の基準は、指定したデータや環境で試した記録がない: AC-08（テストは自作のデータを使う）、AC-09 と AC-27（Bemuse 本体）、AC-18（preview での 512 MiB 級の入力と各種の制限）、AC-35（beatoraja）。Registry はラウドネスをまだ公開しないため、AC-33 の対象はない。preview に残る作業は[運用ガイド](./registry-operations.ja.md#7-未計測のもの)にある。基準を満たしたら、この 2 つの一覧を更新する。

テスト層: parser/resolver・schema・packerのunit、API/D1/R2のintegration、ブラウザE2E、実Bemuseとの互換性テスト、Cloudflare preview負荷テスト。小さい自作fixtureをリポジトリに置き、第三者楽曲の無断再配布を避ける。Bemuse本体の検証対象commitまたはリリースと検証日を記録する。ブラウザのオーディオautoplay制限はユーザー操作を用いたE2Eで検証する。

性能は初期目標として100件の公開検索のp95 500 ms以下（同一リージョンのpreview計測）、大容量uploadのWorkerメモリ上限超過なし、キャッシュ有無・キー音ファイル数別のテストプレイ開始時間を計測する。環境条件と失敗率を併記し、実測前に達成済みと扱わない。

## 12. 実装順序と成果物

1. **互換性スパイク**: Bemuse対象commit固定、実JSON・packer/resolver・catalogのfixtureを確認。native manifest v0のJSON Schema、TypeScript型、validator、digestテストを作る。
2. **読み込み**: native manifest readerを既存playerへ統合し、既存のBemuse読み込みの未完了項目（[Bemuse 実装仕様](./bemuse-spec.ja.md) のチェックリスト）を埋める。アセット解決の規則を runtime-neutral なパッケージへ切り出す。原本ハッシュ・chart fingerprint・profile解決・CORSエラーを検証。
3. **登録MVP**: Registry Worker（`cloudflare.config.ts`、OIDC クライアント登録）、D1 migration、アーティスト（Accounts の射影）/チームの1:1・所属・RBAC、発行主体切替、draft、ブラウザ分割upload、R2、scan job、解析結果UI、権利設定。Cloudflare previewで再開を検証。
4. **生成とテストプレイ**: Container/Workflows、native profile、変換、プレビュー、private preview、再試行。Bemuse exporterと互換fixtureを完成。
5. **公開と検索**: リリース CAS、delivery、catalog、hash resolve、更新・停止、通報・管理者UI、監査、キャッシュ/GC。
6. **Package・コース・難易度表とLibrary**: 収録許諾・Edition管理・公開ページ、アーティスト・チーム・Package別native/Bemuseカタログ、購読・同期・Player選曲統合。コース・段位認定・難易度表の登録・公開・書き出し。外部URLは既存の設定ドキュメントに追加する。Dashboard の要約。
7. **本番準備**: セキュリティ、負荷、quota、コスト計測、クロスブラウザ、Bemuse本体E2E、デプロイ/rollback/障害対応runbook。

成果物: OpenAPI、BMS Release ManifestとLibrary CatalogのJSON Schema、[サービスと環境](./services.ja.md) と Storage ownership の更新、ドキュメントの英語版（`.md`）と日本語版（`.ja.md`）の組、capability辞書、manifest仕様README、D1 migration、Cloudflare設定、Container Dockerfile、UI、テストfixture、互換性マトリクス、ADR、運用runbook。既存monorepoの構造に合わせ、parser・manifest・packaging・registry clientを共有ライブラリに分ける。ユーザー向けCLIは不要だが、開発・CI内部のCLIや自動検証スクリプトは禁止しない。

## 13. 出典と実装前に確定する事項

参照日: 2026-12-07 JST。以下は上流仕様・運用制約の参照先であり、本書で提案したAPI/データモデルは上流仕様そのものではない。

- Bemuse Song Workshop: https://bemuse.ninja/project/docs/song-workshop/
- Bemuse pack format: https://bemuse.ninja/project/docs/bemusepack/
- Bemuse legacy music server: https://bemuse.ninja/project/docs/music-server/
- Bemuse BMS support: https://bemuse.ninja/project/docs/bms-support/
- Bemuse source: https://github.com/bemusic/bemuse
- Official catalog: https://github.com/bemusic/bemuse-official-music-server
- Song Workshop source: https://github.com/bemusic/song-workshop
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- R2 upload: https://developers.cloudflare.com/r2/objects/upload-objects/
- R2 limits: https://developers.cloudflare.com/r2/platform/limits/
- Containers limits: https://developers.cloudflare.com/containers/platform/limits/
- Containers lifecycle: https://developers.cloudflare.com/containers/concepts/architecture/
- Workflows: https://developers.cloudflare.com/workflows/get-started/guide/
- D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- JSON Schema: https://json-schema.org/draft/2020-12
- JCS: https://www.rfc-editor.org/rfc/rfc8785
- UUID: https://www.rfc-editor.org/rfc/rfc9562
- Problem Details: https://www.rfc-editor.org/rfc/rfc9457

リポジトリ内の参照:

- サービスとホスト、ユーザー素材: [サービスと環境](./services.ja.md)、`scripts/cloudflare/env.ts`
- Accounts、プロフィール: [ADR 0008](./adr/0008-accounts-oidc.ja.md)、[ADR 0009](./adr/0009-accounts-profiles.ja.md)、[ADR 0039](./adr/0039-accounts-in-dashboard.ja.md)
- 譜面の識別: [Be-Music Fingerprint 仕様](./fingerprint-spec.ja.md)、`packages/app-scoreboard/src/db/schema.ts`（`chart`、`confirmedChartFile`、`chartset`）
- Bemuse: [Bemuse 実装仕様](./bemuse-spec.ja.md)、`packages/app-play/src/bemuse-server.ts`、`packages/app-play/src/services/bemuse-*.ts`
- 外部URLの取得と設定の同期: `packages/worker-play/src/url-load-proxy.ts`、`packages/worker-play/src/player-settings.ts`
- ラウドネス: [音量の正規化](./loudness-normalization.ja.md)、[ADR 0045](./adr/0045-own-loudness-meter.ja.md)
- アセット解決とドロップ: `packages/chart-model/src/asset-resolution.ts`、`packages/player-browser/src/collection/collection.ts`、`packages/shared-utils/src/core.ts`
- 用語と命名: [用語集](./glossary.ja.md)、[AGENTS.md](../AGENTS.md)

未確定事項（コーディングエージェントが最初のADRで確定）:

- Dashboard が Registry の要約を取得する方法。Registry は Accounts（Dashboard Worker）へ Service Binding を持つため、Dashboard から Registry への binding は相互依存になる（[ADR 0009](./adr/0009-accounts-profiles.ja.md) はこの種の循環を避けた）。ブラウザから Registry の要約 API を呼ぶ方式と比べて決める。決定: ブラウザから呼ぶ（[ADR 0047](./adr/0047-dashboard-reads-registry-summary.ja.md)）。
- 外部の譜面の chart fingerprint を Scoreboard から引く方法（API か Service Binding か）。決定: 方向ごとに 1 本の Service Binding を使い、型は `@be-music/registry-schema` で宣言する。同じバインディングで、両サービスが互いに表示する作品、プレイ人数、楽曲、コース、難易度表もやり取りする（[ADR 0055](./adr/0055-registry-scoreboard-bindings.ja.md)）。
- 難易度表の `header.json`・`data.json` の項目のうち、beatoraja と主要な難易度表が使う範囲。決定済み: header は `name`・`symbol`・`data_url`・`level_order`・`course`、entry は §3.7 の項目。
- Accounts（better-auth）の cookie を `__Host-` 付きにできるか、できない場合の対処。決定: Better Auth に専用の設定はないため、cookie の接頭辞に `__Host-` を含め、Better Auth 自身の `__Secure-` 接頭辞は切る。プラグインがパスを限定する cookie は `Path=/` に書き換える（[ADR 0048](./adr/0048-user-content-subdomain.ja.md)）。
- 原本アーカイブのマルウェア検査の方法（Container で動かす検査器と、その更新）。
- アーティストの Registry 固有項目の範囲と、Accounts でのアカウント削除・統合（guest を含む）の伝え方。
- `presentation.loudness` を出すために Container で Player と同じ描画・メーターを動かせるか。Bemuse の `replaygain` の算出方法。
- Cloudflare契約とContainerのサイズ/費用、Bemuse対象commitと実際のresolver/metadata全項目、codec別互換性と変換品質、FFmpeg のビルド構成、§10.1 に沿った利用規約・プライバシーポリシー・権利申告の文面と法務確認。

実アカウントへのデプロイ、実機互換試験、課金見積もりは本書作成時には未実施。初期上限・API・manifest v0は実装提案であり、ユーザー素材をサブドメイン `usercontent.be-music.app` から配信すること・公開ファイルも Delivery Worker 経由で配信すること・Package固定Edition方式・チーム単位の共同管理・明示収録許諾・差分のTrack関連付け承認・Account必須の永続購読・同期頻度も今回の設計判断である。テストまたは既存実装との衝突がある場合は理由をADRへ記録すること。
