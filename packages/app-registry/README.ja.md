[English version](./README.md)

# @be-music/app-registry

Be-Music Registry の Worker を Cloudflare Workers 上で動かす Hono アプリです。レコードは D1、ファイルは R2 に保存します。[実装仕様](../../docs/registry-spec.ja.md) · [運用手順](../../docs/registry-operations.ja.md)

## 実装済みのもの

Registry HTTP API v0 のうち publisher の部分です（仕様の §3.4 と §7）。

- `GET` / `PATCH /v0/me/artist`: アカウントごとに 1 つのアーティスト。最初に使うときに作ります。slug と表示名は Accounts の公開プロフィールに従い、Registry は自己紹介とリンクだけを保存します。
- `GET /v0/me/publishers`: そのアカウントが公開に使える Publisher（自分のアーティストと、所属するチームとそのロール）。
- `GET /v0/artists`、`GET /v0/teams`（`?q=&cursor=&limit=`）と `GET /v0/artists/:id`、`GET /v0/teams/:id`。
- `POST /v0/teams` と `PATCH /v0/teams/:id`: チームの作成と、名前や slug の変更。チーム、Package、コース、難易度表を作るとき、slug は任意です。省略すると ID を slug に使い、この ID は検索の対象になりません。
- `GET /v0/teams/:id/members`、`PATCH` / `DELETE /v0/teams/:id/members/:accountId`: メンバーの一覧、ロールの変更、脱退と除名。最後の owner は脱退も降格もできません。
- `GET` / `POST /v0/teams/:id/invitations`、`DELETE /v0/teams/:id/invitations/:invitationId`、`POST /v0/invitations/:id/accept`: チームへの招待です。招待は 7 日で期限が切れ、承諾できるのは一度だけです。アーティストを指定すると、そのアカウントだけを招待します。`artistId` を省くと、リンクから最初に承諾したアカウントが参加します。

更新には、ゲストではないアカウントでのサインインが必要です。この API 向けの Accounts アクセストークンか、`Origin` が完全に一致する Registry のホスト専用セッションを使います。作成の POST には `Idempotency-Key` が必要です。エラーは `application/problem+json` で返します。更新はすべて監査イベントに記録します。

draft とアップロードです（仕様の §5.1 と §8）。

- `POST /v0/drafts`、`GET` / `PATCH /v0/drafts/:id`: そのアカウントが作者として使える Publisher（自分のアーティスト、または任意のロールで所属するチーム）の下の draft。曲の名前と権利を設定します。`PATCH` には draft の ETag（generation）を `If-Match` で送る必要があり、generation を 1 つ進めます。
- `POST /v0/drafts/:id/uploads`、`GET /v0/drafts/:id/uploads`、`GET /v0/uploads/:id`: ファイルのパスごとに 1 つの R2 multipart upload。R2 のキーはサーバーが決めます。同じパスで送り直したファイルは前のファイルを置き換えます。大文字小文字や正規化だけが違うパスは拒否します。draft に入るのは最大 10,000 ファイル、合計 2 GiB で、1 ファイルは最大 512 MiB です。`modifiedAt`（`2008-05-01T21:30:13+09:00`）でファイルの日時を渡すと、楽曲の ZIP にその日時が残ります。バンドルのエントリーは DOS フィールドと拡張タイムスタンプで、申告は `modifiedAt` で日時を渡します。
- `PUT /v0/uploads/:id/parts/:number`、`POST /v0/uploads/:id/complete`、`DELETE /v0/uploads/:id`: part はちょうど 16 MiB（最後だけ短い）で、順不同で送れ、失われたら送り直せます。アップロードは受け取った part の一覧を返すので、中断したアップロードは残りだけを送ります。期限は 24 時間です。完了時には、すべての part と保存されたサイズを確かめます。
- `POST /v0/drafts/:id/upload-bundles`: 小さいファイルを 1 回のリクエストでまとめて送ります。本文は無圧縮で格納したエントリの ZIP で、ファイルの合計は 16 MiB まで、エントリは 500 個までです。各ファイルはそれぞれ完了したアップロードになり、同じパスの以前のファイルを置き換えます。下書きの容量制限には、バンドル全体が収まるときだけ受け入れます。
- `POST /v0/drafts/:id/upload-claims`: Registry がすでに持っているファイルを、送らずに draft のファイルとして受け付けます。1 回に 200 ファイルまで、それぞれのパス、サイズ、SHA-256 と、送信者がそのバイト列を持っていることの証明（`be-music-registry-claim-v1\n{draftId}\n` にファイルを続けたものの SHA-256）を渡します。応答の `items` は受理した申告、`deferred` は申告し直すパスです。それ以外のファイルは通常どおり送ります（[仕様](../../docs/registry-spec.ja.md) §5.1）。
- `POST /v0/drafts/:id/inventory/commit`（`If-Match` 付き）は、その generation のファイルを確定して scan ジョブを登録します。`GET /v0/jobs/:id` でジョブを確認できます。

- `POST` / `GET /v0/drafts/:id/rights-declarations`: アップロードした人の権利宣言（仕様の §10.1）。立場（作者、権利者から許諾を得た配布者、差分譜面の作者）と、許可する用途それぞれ、差分なら本体の BMSの URL を受け取ります。Registry は規約のバージョン、アカウント、Publisher、日時を記録します。今の規約（`TERMS_VERSION`）と違うバージョンでの宣言は拒否します。draft は最新の宣言と、権利設定で有効にしたのに宣言されていない用途を返します。

draft の状態と generation は仕様の §8 に従います。その Publisher で作者として操作できないアカウントには、draft、アップロード、ジョブのいずれも 404 を返します。

scan です（仕様の §5.2）。

- inventory の確定は、応答を返した直後に scan を始めます。1 分ごとの Cron Trigger が、待ちの scan と、Worker が途中で止まった scan（lease は 10 分）を拾います。3 回失敗した scan は失敗として終えます。
- scan はすべてのファイルを staging から読み、SHA-256 をサーバーで計算します。各譜面を `@be-music/chart-parser` で解析し、MD5、譜面 fingerprint、エンコーディング、モード、特徴を求めます。譜面の音声、BGA、画像は、プレイヤーと同じ `@be-music/chart-model` の規則で解決します（`src/scan/analyze.ts`）。
- レポートは staging に保存し、`GET /v0/drafts/:id/scan-report` は最新の scan のレポートを返します。設定を編集してもファイルは変わらないため、このレポートはそのまま有効です。エラーがある draft は NEEDS_FIX に、それ以外は SCANNED に進みます。draft がすでに別の generation に進んでいれば、その scan は適用せずにキャンセルします。
- `POST /v0/jobs/:id/cancel` と `/retry` で scan や準備を止めたり、やり直したりできます。

準備とテストプレイ（仕様の §3.3、§4、§5）:

- `POST /v0/drafts/:id/prepare`（`If-Match` と `Idempotency-Key` が必要）は、SCANNED または READY の draft の準備をキューに入れます。権利設定で有効にした用途はすべて宣言済みで、ブラウザでのプレイが有効になっている必要があります。scan と同じく、レスポンスの直後に実行し、Cron の巡回でも拾います。`JOB_WORKFLOW` バインディングがあれば、どちらもリクエストの Worker では実行せず、Workflow のインスタンス（`src/jobs/workflow.ts`）を開始します。そのため、数分かかるジョブも実行できます。試行回数と lease は引き続き D1 で管理し、処理が進むたびに lease を延長します。
- 準備では、すべてのファイルを SHA-256 をキーに artifacts バケット（`blobs/<sha256>`）へコピーします。R2 が書き込み時にハッシュを検証します。そのうえで manifest v0（`@be-music/registry-schema`）を書きます。`derivatives` の権利がなければ profile は 1 つで、元のファイルを配布できるなら `native-original`、そうでなければ元の素材をそのまま渡す `native-web`（`passthrough-0`）です。権利があれば、lossless の音声（WAV、FLAC）と BMP 画像を変換用 Container で変換します。ブラウザ向けの profile `native-web-opus` には Ogg Opus と lossless の WebP、ダウンロード向けの `native-web` には Ogg Vorbis と PNG を入れます（`src/prepare/web-profiles.ts`、仕様の §5.3.1）。50 ms 未満のファイル、読めないファイル、変換しても小さくならないファイルはそのまま渡します。ブラウザが再生できない BGA 動画（MPEG、AVI、WMV）も、動画用 Container で WebM の VP9 に変換します（`src/prepare/web-videos.ts`、仕様の §5.3.2）。ブラウザ向けの profile が、譜面が指すパスのままこの動画を配信します。`.bmd` 譜面が指定する SoundFont も、譜面が鳴らす音色と音だけを残して、動画用 Container で Be-Music の既定の音源と同じく Ogg Vorbis サンプルの SFe バンクに圧縮します（`src/prepare/web-sound-fonts.ts`、仕様の §5.3.3）。これを配信するのはブラウザ向けの profile だけです。各 profile は自分が配信するファイルをバンドルにまとめます。音声ファイルが揃わない譜面は manifest に記述しますが、profile には含めません。draft は READY になり、`GET /v0/drafts/:id/prepared` が manifest と概要を返します。
- 権利で Bemuse への配信を許可していれば、準備では manifest の隣に Bemuse 向けの書き出しも作り、`distributions.bemuse` として載せます（仕様の §6）。対象は、5K または 7K の BMS 譜面のうち、最も多くの譜面がある 1 つのフォルダーにあって、音声ファイルがすべて解決できるものです。譜面は変更せずに含めます。各音声は、Bemuse が最初に探す名前（`#WAV` の名前の拡張子を `.ogg` にしたもの）で `.bemuse` チャンクに詰めます。チャンクは 1 つずつ書き（`@be-music/chart-writer`）、`assets/metadata.json` と `bemuse-song.json` も書きます。Ogg の音声はそのまま詰め、それ以外は変換用 Container で Ogg Vorbis に変換します。変換には権利（`derivatives`）の許可が必要です。概要には、除いた譜面とその理由、または書き出しを作らなかった理由を載せます。下書きのページにも同じ内容を表示します。
- 変換用 Container（`container/Dockerfile`）は、digest で固定した Chainguard の wolfi-base イメージ（glibc と BusyBox のディストリビューション）に、ビルド済みの FFmpeg と Node を入れたものです。root 以外のユーザーで、ネットワークなしで動きます。FFmpeg は BtbN/FFmpeg-Builds が配布する 8.1 系の LGPL ビルド（GPL と nonfree のコンポーネントを含みません）で、配布元が残す月末の autobuild を使います。ビルド時にアーカイブの SHA-256 を確かめます。`ConverterContainer` Durable Object が `exec` で操作し、レシピは単なる引数の配列です（`src/convert/recipes.ts`）。データは RPC で受け渡すので、Container は認証情報を持ちません。変換結果は、できたそばからレシピと元ファイルの SHA-256 をキーに保存します（`derived/<recipeId>/<sha256>`）。そのため、再実行したときや別の draft に同じファイルがあるときは、残りだけを変換します。
- どちらの Container も、Cloudflare の Durable Object スケジューリングポリシーで動きます。`ConverterObject` と `VideoConverterObject` は、ここで説明する 2 つのクラスを継承し、インスタンスの大きさとラベルを指定してイメージを起動します（`src/convert/scheduled-container.ts`）。継承元の 2 つのクラスには、非推奨になった既定のポリシーの application も残してあります。切り替えを戻せるようにするためで、いずれ削除します（[運用手順](../../docs/registry-operations.ja.md) §2.4）。
- 動画用 Container は、同じイメージをより大きいインスタンス（`standard-2`）で動かすものです。動画は RPC で渡すには大きく、変換に数分かかります。そこで `VideoConverterContainer` Durable Object が原本を R2 から Container へストリームで流し、FFmpeg をバックグラウンドで起動して、すぐに戻ります。準備のジョブは 1 秒後に問い合わせ、FFmpeg が終わるまで間隔を最大 5 秒まで延ばしながら問い合わせを続け、終了を見つけた呼び出しが結果を R2 へストリームで書き込みます（`src/convert/video-container.ts`、`src/convert/video-commands.ts`）。変換はレシピと元ファイルで識別するので、準備が止まって再開しても、動いている変換をそのまま引き継ぎます。イメージには Node も入っていて、`pnpm run build:container` が bundle した 3 つのコマンド、SoundFont の圧縮（`container/compress-soundfont.ts`）、プレビューの生成（`container/render-preview.ts`）、scan で使う 8 MiB を超える譜面の解析（`container/analyze-chart.ts`、仕様の 5.2 節）を実行します。どの譜面にも `#PREVIEW` がなければ、準備では譜面を 1 つ選んで音声ごとレンダリングし、最も音量の大きい 30 秒を Ogg Vorbis で配信します（`src/prepare/release-preview.ts`、仕様の 5.3.4 節）。
- `POST /v0/drafts/:id/previews` は非公開のプレビューを返します。`SESSION_SECRET` で署名した 1 時間有効の manifest URL と、それを開く Be-Music Play の URL です。`/preview/:token/manifest.json` と `/preview/:token/files/:sha256` は、リンクを持つ人なら誰にでも、manifest とそこに載ったファイルをキャッシュさせずに返します。draft が変わると 410 を返します。Bemuse 向けの書き出しがあれば、プレビューは `/preview/:token/bemuse/…` も返し、`bemuse-song.json` の URL も返します。プレビューのリンクをほかのサイトに渡すことはなく、Bemuse で開けるのは公開済みのリリースだけです。

作者向けのページです（仕様の §3.1）。共通のサービステーマを使い、サーバーで描画します。

- `/` は公開のトップページです。`/studio` は、そのアカウントが作者として操作できる draft の一覧です。名義にする Publisher を選んで新しい draft を作れます（同じ一覧を `GET /v0/drafts` でも返します）。
- 登録はどの状態でもアーカイブでき、内容を変えずに作者の一覧と集計から外せます。`PUT /v0/drafts/:id/archive` でアーカイブし、`DELETE` で元に戻します。アーカイブした登録は `GET /v0/drafts?archived=true` と `/studio/archived` で一覧できます。公開中のリリースは公開されたままです。
- `/studio/transfers` は、回答待ちの転送の一覧です。複数を選んで、まとめて承認・辞退・取り消しができます。`/studio/transfers/new` では、楽曲（`track`。Release から指定するときは `release`）や Package（`package`）を別の Publisher に転送する申請を出します。
- `/drafts/:id` は draft 1 件のページです。アップロード、scan の状態と結果（譜面、モード、BPM、エンコーディング、MD5、問題）、情報、権利を表示します。準備の状態も表示します。scan や準備の実行中は 2 秒ごとに表示を更新します。クライアントのスクリプトが動かないときは 5 秒ごとに再読み込みします。準備が済むと、Be-Music Play の埋め込みでプレビューを再生します。埋め込みの枠は `/drafts/:id/preview-embed` を読み、読み込むたびに新しいプレビューのリンクで埋め込みへリダイレクトします。「Be-Music Play で試す」ボタンは、そのたびに新しいプレビューを通常の Play で開きます。
- クライアントのスクリプト（`client/`。`build:client` が `src/pages/client.generated.ts` にまとめます）は、アップロード、登録フォーム、編集画面を動かします。アップロードはファイル、フォルダー、ドロップを受け付け、ZIP はページの中で開きます。各ファイルを part に分けて再試行しながら送り、一時停止もできます。Registry がすでに持っている分から再開するので、再読み込みしたあとに同じファイルを選び直せば、足りない part だけを送ります。Registry のページ間のリンクと検索は、次のページを読み込まずに差し替えます（`client/navigation.ts`）。そのため、動いているアップロードは、作者がほかのページを開いている間も右下のパネルで続き、元のページを開き直すとそのページのアップロード欄に戻ります（`client/upload-dock.ts`）。
- フォームはページと同じパスに送り、API と同じ処理と同じ Origin の確認を通ります。権利のフォームは、宣言した用途そのものを draft の権利設定にします。

scan は Worker または Workflow の中で動き、まだ Container は使いません。LRX の譜面はまだ scan せず、512 MiB を超える ZIP は先に展開する必要があります。

公開とリリースです（仕様の §4.6、§7、§8、§9.2）。

- `POST /v0/drafts/:id/publish`（`If-Match`、`Idempotency-Key`、`public`・`unlisted`・`private` のいずれかの `visibility` が必要）は、READY の draft をリリースにします。Publisher の owner か admin が必要で、権利宣言が準備時の権利を今も満たしている必要があります。準備した manifest にリリースの ID、revision、日時を入れ、ファイルの URL をリリース自身のパス（`/releases/:releaseId/…`）に移します。公開では、載せるファイルがすべて artifacts バケットにあることを確かめ、manifest を `releases/<id>/manifest.json` に書きます。そのうえで 1 つの D1 バッチを実行します。リリースの行は、draft がその generation のまま READY で、Distribution の次の revision が空いているときだけ挿入します。後続の文（曲、譜面とそのハッシュ、blob、Distribution の最新、draft、outbox、監査）は、その行があるときだけ実行します。
- Publisher の `distributionId` を指定して作った draft は、その Distribution の次の revision として公開します。譜面の ID は、パスが同じもの、なければ中身が同じものから引き継ぎます。
- `POST /v0/releases/:id/yank` はリリースを取り下げます。manifest とファイルは 410 を返し、別のリリースを公開するまで Distribution の最新はなくなります。
- `GET /v0/distributions/:id` は最新のリリースと履歴を返します。`GET /v0/distributions/:id/releases/:revision/manifest` は変更されない manifest を、その digest を ETag にして返します。非公開のリリースは Publisher の作者にだけ見せます。
- `GET /releases/:releaseId/files/:sha256` と `/releases/:releaseId/bemuse/…` は、公開されたリリースのファイルを返します。返すのは manifest に載った blob だけで、HEAD、バイト範囲（206 と 416）、`If-None-Match`、CORS `*`、60 秒のキャッシュに対応します。リリースの状態はリクエストのたびに確かめます。`USER_CONTENT_DOMAIN`（`.env.cloudflare`）を設定すると、専用のホスト（`USER_CONTENT_ORIGIN`。本番は `usercontent.be-music.app`）で返します。そのホストはほかには何も返さず、Registry のホストはこれらを返さなくなります。本番では設定してください。設定しなければ Registry のホストが返します。
- `GET /releases/packages/:id/original.zip` と `compact.zip` は、公開済みで非公開設定でない Package の収録曲のうち、ダウンロードが許可されているものを、曲ごとのフォルダに分けた 1 つの ZIP で返します。ZIP は読み出し時に作り、HEAD、バイト範囲、`If-Range` に対応します。
- `GET /v0/charts/resolve?sha256=|md5=|fingerprint=` は、その譜面を配信する公開リリースを新しい順にすべて返します。`GET /v0/tracks?q=&cursor=&limit=` は公開された曲を、タイトル、アーティスト、ジャンル、譜面のサブタイトル、公開者名の部分一致（NFKC、大文字小文字を区別しない）で検索します。空白で区切ると、すべての語を含む曲を語の順序に関係なく返します。カーソルは公開日時とリリース ID です。`GET /v0/tracks/:id` は公開された曲とその譜面を返します。`GET /v0/pages/resolve?path=` は、アーティスト、チーム、パッケージ、コース、難易度表の公開ページのパスから、その対象の種類、ID、名前を返します。Be-Music Play の「Be-Music Registry」フォルダ向けに、`GET /v0/discover/new?cursor=&limit=` は新しい公開リリースを譜面の概要、公開年、ジャンル付きのカタログのエントリーとして返し、`GET /v0/discover/packages?cursor=&limit=` は公開パッケージを新しい順に、それぞれのカタログ URL 付きで返します。どちらも検索の回数制限の対象外です。
- `POST /v0/reports` は、そのアカウントが見られるリリースについて通報します。本文は R2 に保存し、D1 には参照だけを残します。`contact`、権利者または代理人の `name`、対象の `work`、権利の根拠の `basis` は任意です。通報を受け付けただけでは、リリースの公開状態は変わりません。保留にするか取り下げるかは、モデレーターが判断します（仕様の §10.1）。

カタログ、モデレーション、後片付けです（仕様の §3.6、§6.2、§8、§10）。

- `GET /v0/catalogs/:type/:id?cursor=` は、アーティスト、チーム、曲の native カタログ（BMS Library Catalog v0）を返します。各 Distribution の最新の公開リリースを、1 ページ 200 件で返します。譜面のカタログ（`chart`）は、その譜面の Distribution の最新の公開リリースを、その譜面に絞って返します。`GET /bemuse/index.json`、`/bemuse/artists/:id/index.json`、`/bemuse/teams/:id/index.json` は、Bemuse 向けの書き出しがあるリリースの Bemuse music server 用の index を返します。各曲の `path` はリリースの書き出しを指します。限定公開、非公開、停止中、取り下げ済みのリリースは、どのカタログにも載せません。
- カタログごとに、D1 に generation を、R2 にそのスナップショットを持ちます。リリースの公開、取り下げ、停止、再開は outbox にイベントを書きます。outbox はレスポンスの直後と Cron の実行ごとに処理し、影響するカタログの generation を進めてスナップショットを作ります。カーソルは generation を含みます。始めたときのスナップショットで最後までたどれ、そのスナップショットが回収されたあとは 409 `catalog-changed` を返します。失敗したイベントは待ち時間を倍にしながら再試行し、8 回失敗したら脇に置きます。
- `MODERATOR_SUBS` に並べたアカウントがモデレーターです。`GET /v0/admin/reports`、`POST /v0/admin/reports/:id/decision`（通報を未対応のまま残して配信を止める `hold`、`takedown`、保留を解く `dismiss`）、`POST /v0/admin/releases/:id/takedown` と `/admin` ページを使えます。`/admin/studio` では、Publisher を検索して、下書きや非公開の作品を含む Studio を閲覧できます（変更はできません）。アカウントごとに 1 日のドラフトの上限を変えたり、無制限にしたりもできます（[運用手順](../../docs/registry-operations.ja.md#54-account-ごとに-1-日の上限を変える)）。フィンガープリントの計算方法を変えたあとは、`POST /v0/admin/fingerprints/recompute` で保存済みの値を計算し直せます（[運用手順](../../docs/registry-operations.ja.md#53-フィンガープリントの再計算)）。それ以外のアカウントには 404 を返します。モデレーターの操作は、そのアカウントで監査ログに残します。
- Cron は 1 時間ごとに、どこからも参照されない R2 のオブジェクトを猶予期間のあとで回収します。対象は、競合に負けた公開の manifest（1 日）、古い generation のカタログのスナップショット（1 時間）、draft の最新でもリリースの Bemuse 向け書き出しでもない準備（7 日）です。blob は draft とリリースで共有するため、まだ回収しません。
- draft のページでは、登録内容の公開範囲で公開します。登録内容を送信したとき、配信準備済みの draft は、曲の情報と権利が変わっていなければすぐに公開し、変わっていればもう一度配信準備してから公開します。別の公開ボタンはありません。公開後はリリースと manifest へのリンク、取り下げのボタンを表示します。

配信のレスポンスはサーバー側でキャッシュしないので、取り下げは新しいリクエストにすぐ反映されます。クライアントは最大 60 秒までレスポンスを再利用することがあります。異議申し立てと公開前の審査は後で追加します。

Package と購読です（仕様の §3.4、§3.5、§7）。

- `POST /v0/packages` は、Publisher の下に空の draft を持つ Package を作ります。作成はメンバーなら誰でもできます。`GET`/`PATCH /v0/packages/:id/draft`（`If-Match` 付き）で、タイトル、説明、公開範囲（`public`、`unlisted`、`private`）、順序付きのエントリーを編集します。エントリーはリリースと、必要なら選んだ譜面の一覧です。Package に載せられないエントリーがあれば、編集を断ります（409 `entry-not-allowed`）。
- Package に載せられるのは、所有者自身の公開リリース（限定公開か非公開の Package なら限定公開のリリースも）と、配布者が許可したほかの Publisher の公開リリースです。許可は `PUT`/`DELETE /v0/releases/:id/package-grants/:packageId` で Package ごとに、`…/public` ですべての公開 Package に出し、`GET /v0/releases/:id/package-grants` で確かめます。管理できるのは、そのリリースの owner、admin、アーティストだけです。非公開のリリースはどの Package にも載りません。
- `POST /v0/packages/:id/publish`（`If-Match` 付き。owner、admin、アーティスト）は、draft を次の Edition として公開します。draft の generation、revision、各エントリーの許可を 1 つの D1 batch で確かめます。Edition は変わりません。`GET /v0/packages/:id/editions/:revision` は、リリースが取り下げられたか許可が取り消されたエントリーを利用不可として返し、ETag もそれに合わせて変わります。`POST /v0/packages/:id/yank` は Package を取り下げます。載っていたリリースの公開はそのままです。
- `GET /v0/catalogs/package/:id` と `/bemuse/packages/:id/index.json` は、最新の Edition のうち利用できるエントリーを順に返します。native カタログは Edition を `editionId`、その番号を `revision` に載せ、Bemuse 向けは選んだ譜面だけを残します。Edition の公開、Package の取り下げ、許可の付与と取り消し、載っているリリースの変更があると、outbox で作り直します。`GET /v0/packages?q=&cursor=` は公開 Package をスラッグとタイトルで検索し、`GET /v0/packages/:id` は 1 件を返します。
- `GET /v0/me/subscriptions`、`PUT`/`DELETE /v0/me/subscriptions/:type/:id` は、アーティスト、チーム、曲、公開 Package、譜面の購読をアカウントごとに保存します。各購読にはカタログの URL が付きます。同じ対象をもう一度購読すると同じ購読を返します（初回は 201、2 回目以降は 200）。ゲストは購読できません。`GET /v0/me/library/contains?type=&id=` は、対象をアカウントのライブラリに入れている購読を返します。
- `GET /v0/me/summary` は、Dashboard の Registry カード向けに、サインイン中のアカウントの作業中と修正が必要なドラフト、失敗したジョブ、公開中のリリース、Package、コース、難易度表、未対応の報告、購読と直近 7 日に更新された購読を数えます。ブラウザーから資格情報付きで読めるのは Dashboard（Accounts の issuer のオリジン）だけです（[ADR 0047](../../docs/adr/0047-dashboard-reads-registry-summary.ja.md)）。

ページです（仕様の §3.4、§3.5）。

- `/artists`、`/tracks`、`/packages`、`/courses`、`/difficulty-tables` は、検索のできる公開一覧です（`?q=`、次のページは `?cursor=`）。API の検索と同じく、検索のレート制限の対象です。一覧に出るのは誰でも見つけられるものだけです。つまり、公開中かつ public で保留されていないリリースと、公開中の public な Package、コース、難易度表のうち、有効な Publisher のものです。`/artists` には、そうした楽曲が 1 つ以上あるアーティストが並びます。ヘッダーの「探す」と「管理する」で、公開一覧と同じ種類の管理画面を行き来できます。
- 「管理する」では、クリエイターを選んで楽曲（`/studio/tracks`）、パッケージ（`/studio/packages`）、コース（`/studio/courses`）、難易度表（`/studio/tables`）を作成・編集できます。`/tables` は `/difficulty-tables` へ移動します。`/packages/:id/edit` では、基本情報の編集、Publisher 自身のリリースや ID を指定したリリースの追加、エントリーの並べ替えと削除、Edition の公開、Package の取り下げができます。下書きのエントリーは Be-Music Play の埋め込みで再生できます。埋め込みの枠は `/packages/:id/preview-embed` を読み、そこが `/preview/packages/:token/catalog.json`（次の Edition が並べるエントリーのカタログ）への 1 時間有効なリンクに署名して、埋め込みへリダイレクトします。下書きが変わると、そのリンクは止まります（410）。作品の作者が Registry を使っていないときのために、Package の所有者の名義でその Package 向けの登録を始められます（`POST /packages/:id/drafts`、または `POST /v0/drafts` の `packageId`）。進行中の登録はこのページに並びます。登録の下書きのページからは Package に戻れ、公開したリリースは、Package が収録できるものならエントリーの末尾に加わります。
- `/artists/:slug`、`/teams/:slug`、`/packages/:slug` は公開ページです。いま公開しているもの、楽曲ごとの「プレイ」リンク（リリースを Be-Music Play の選曲画面で開く `https://play…/?release=<リリース ID>&from=…`）、カタログの URL（Package のページは、全エントリーを Be-Music Play の埋め込み `https://play…/embed/?catalog=<カタログの URL>` で表示し、コピー用の iframe のコードも示します）、`https://play…/library/add?type=…&id=…` への「ライブラリに追加」リンクを表示します。このリンクはプレイヤーの確認画面を開くだけで、ログインしていなければそこでログインを求めます。すでにライブラリにあるアカウントには、ボタンを「ライブラリにあります」にして理由を示します（`src/library/contains.ts`）。アーティストのページには自己紹介とリンクも表示し、`/artists/:id` からもこのページに移動します。
- `/artists/:slug/tracks/:trackId`（チームの楽曲は `/teams/:slug/tracks/:trackId`）は楽曲のページです。譜面のモード、レベル、BPM、ファイル、MD5 と、テストプレイのボタン、ライブラリに追加するボタンを表示します。`/tracks/:id` からもこのページに移動でき、この URL は Publisher のハンドルが変わっても変わりません。`/artists/:slug/tracks` は、楽曲が並ぶアーティストのページへ移動します。
- ヘッダーの言語メニューが付ける `?lang=en` と `?lang=ja` は、そのページの言語を選びます。選んだ言語は cookie（`be-music-lang`）に残り、次のページからも使います。
- 公開済みのリリースの draft ページでは、所有者がすべての公開 Package への掲載を許可したり、やめたりできます。

プレイヤーは Scoreboard を通じて Account のサブスクリプションを扱います。`RegistryLibrary` エントリポイント（`src/library/entrypoint.ts`）が、Scoreboard がサインインさせた Account について、同じサブスクリプション操作を service binding で提供します。このエントリポイントは、譜面やコースの公開先と、取り込むべき難易度表も Scoreboard に伝え、その表のファイルを返します（[ADR 0055](../../docs/adr/0055-registry-scoreboard-bindings.ja.md)）。逆に、楽曲ページは各譜面の Scoreboard のランキングとプレイ人数を、コースページはコースのランキングを示し、ドラフトのページは Scoreboard の同じ作品の Track を候補として表示します。作品は 1 時間ごとの処理で記録します（`src/scoreboard/`）。Scoreboard へのリンクには `SCOREBOARD_ORIGIN` を使います。Accounts は Scoreboard 向けにしかトークンを発行しないため、プレイヤーが Account として Registry API を呼ぶことはありません。

コースと段位認定です（仕様の §3.7、§7）。

- `POST /v0/courses` は、Publisher の下に空の draft を持つコース（`grade`、`expert`、`nonstop`）を作ります。`GET`/`PATCH /v0/courses/:id/draft`（`If-Match` 付き）で、名前、公開範囲、ステージ（MD5 と SHA-256 の一方か両方と、タイトル）、制約、トロフィー、キー数、ノンストップのつなぎ方を編集します。Package と同じく、編集はメンバー、公開と取り下げは owner、admin、アーティストが行います。
- `POST /v0/courses/:id/publish` は、各ステージの譜面 fingerprint をハッシュで探します。まず公開済みで非公開でないリリースの chart revision と、コースや表のために特定した譜面ファイルを、次に `SCOREBOARD` binding（`ScoreboardCharts` エントリポイント）を通じて Scoreboard の確認済みの譜面ファイルを探します。譜面が見つからないステージや、ハッシュが別々の譜面を指すステージがあると、コースは draft のままです（409 `chart-not-found`）。レーンオプションの制約がない段位認定も同様です（409 `invalid-course`）。公開のたびに、Scoreboard と同じコース fingerprint（`bmcourse0:…`）を持つ変わらないリビジョンができます。ノンストップのコースは、LR2 の配置での fingerprint も返します。
- `GET /v0/courses?q=&fingerprint=&cursor=` は、公開コースをスラッグと名前、またはコース fingerprint で検索し、`GET /v0/courses/:id` は 1 件を返します。`GET /v0/courses/:id/export?format=lr2crs|beatoraja` は、最新のリビジョンを Be-Music Play が読み戻せる形で書き出します。LR2 には全ステージの MD5 が必要で、beatoraja にはノンストップのコースがありません。`POST /v0/courses/:id/yank` はコースを取り下げます。
- `POST /v0/chart-identities` は、Registry にない譜面ファイル（multipart の `files`、32 個まで）を受け取り、それぞれの SHA-256、MD5、譜面 fingerprint、タイトル、アーティストを返して記録します。ファイルそのものやほかの内容は残しません。譜面として読めないファイルがあれば、リクエスト全体を断ります（422）。特定済みのファイルの記録は、フィンガープリントの変更で古くなっていない限り、そのまま残ります。
- `/courses` は公開コースの一覧で、アカウント自身のコースと作成フォームも表示します。`/courses/:id/edit` は編集と公開で、譜面ファイルからステージを追加でき、draft のままになった理由も表示します。`/courses/:slug` は公開ページで、ステージ、fingerprint、エクスポートのほか、ライブラリに追加せずに選曲画面でコースを開く「Be-Music Play でプレイ」リンク（`https://play…/?course=<コース ID>`）と、「コースを追加」リンクを表示します。一覧のコースの行にも、この 2 つのリンクがあります。

難易度表です（仕様の §3.7、§7）。

- `POST /v0/tables` は、Publisher の下に名前と記号を持つ表を作ります。`GET`/`PATCH /v0/tables/:id/draft`（`If-Match` 付き）で、名前、記号、公開範囲、レベルの順序、ヘッダーに載せる公開済みのコース、譜面を編集します。譜面はまとめて置き換え、最大 2,000 件です。各譜面はレベルと MD5 を持ち、必要に応じて SHA-256、タイトル、アーティスト、本体と差分の HTTPS の URL、コメント、その譜面を配布する Registry のリリースの ID を持ちます。リリースは公開済みかつ公開範囲が公開で、そのハッシュの譜面を配布している必要があります。譜面には、Registry か Scoreboard が知っている譜面 fingerprint が付きます。編集はチームのメンバー、公開は owner、admin、アーティストが行います。
- `POST /v0/tables/:id/publish` は、リビジョンの `header.json` と `data.json` を R2 に書き、リビジョンを記録します。URL のないリリースの譜面には、その曲のページへのリンクが付きます。`/tables/{slug}/` は最新のリビジョンを、サインインなしで CORS 付きで配信します。`<meta name="bmstable" content="header.json">` を持ち、譜面をレベルごとに並べて「Be-Music Play に追加」リンクを置く HTML ページ、`header.json`（`name`、`symbol`、`data_url`、`level_order`、`course`）、`data.json` です。リリースが取り下げ、保留、限定公開、非公開になった譜面は、配信するデータからすぐ外れ、次の公開では受け付けません。`GET /v0/courses/:id` と `GET /v0/tables/:id` は CORS `*` で答えるので、プレイヤーは資格情報なしで公開されたコースや難易度表を読めます。
- `GET /v0/tables?q=&cursor=` は公開されている表を検索し、`GET /v0/tables/:id` は 1 件を返します。`GET /v0/tables/:id/revisions` はすべての公開を一覧し、`…/revisions/:revision/data.json` は以前のリビジョンを返します。`POST /v0/tables/:id/yank` は表を取り下げます。
- `/difficulty-tables` は公開されている表の一覧で、それぞれ `/tables/{slug}/` へリンクし、アカウント自身の表と作成フォームも表示します。`/tables/:id/edit` では、譜面をタブ区切りの行で編集し、リリースの譜面すべてや譜面ファイルの譜面を 1 つのレベルに追加し、表を公開し、リビジョンを確認できます。

## Discover の掲載設定

デプロイ時に、環境変数 DISCOVERY_EVENT_PACKAGES にイベントに関連する公開パッケージの ID をカンマで区切って指定します。掲載をやめるには設定を空にして再デプロイします。データベースの変更は不要です。

Registry の更新前に D1 マイグレーション 0021 を適用します。新着とパッケージの一覧には別々の世代があります。次ページの取得には nextCursor をそのまま渡します。世代が変わった場合や旧形式のカーソルを渡した場合は HTTP 409 が返るため、先頭から更新します。旧版に戻す場合は追加したテーブルとトリガーを残せます。

## 準備

D1 のデータベース（`cf d1 create --name registry --primary-location-hint apac`、`registry-preview` も同様）を作り、ID を `REGISTRY_D1_PRODUCTION_ID` と `REGISTRY_D1_PREVIEW_ID`（`.env.cloudflare`）に入れます。R2 のバケット `registry-staging`、`registry-artifacts` と、それぞれの `-preview` を作ります。Worker には secret が 2 つ要ります。`SESSION_SECRET` と、モデレーターのアカウント ID をカンマ区切りで並べた `MODERATOR_SUBS` です。Push 通知を使うには `VAPID_KEY` も設定します（[作り方](../../docs/services.ja.md#8-通知)）。まだ存在しない Worker には、最初のデプロイで `NAME=value` を並べたファイルから渡します（`cf deploy --secrets-file <file>`）。デプロイが終わったら、このファイルは削除します。以後は `read -rs value && cf workers secrets update <NAME> --worker <worker> --type secret_text --text "$value"` で 1 つずつ変えます。`read -rs` は入力した値を画面に出さず、シェルの履歴にも残しません。`registry` の OIDC クライアントは、Dashboard が `SERVICE_NAMES`（`scripts/cloudflare/env.ts`）から登録します。

## ローカル開発

```bash
cp .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm dev
```

`pnpm dev` はクライアントと Worker をビルドし、Registry を <http://localhost:8788> で配信します（`cf dev`）。D1、R2 のバケット、Workflows はローカルのもので、状態は `.cloudflare/state` に置かれます。最初からやり直すには、このディレクトリを消してマイグレーションを適用し直します。

開発サーバーに Accounts は要りません。`.dev.vars` の `DEV_ACCOUNT_SUB` を設定すると、ループバックのホストへのリクエストはすべてそのアカウントでサインインした扱いになり、「Local developer」というアーティストが付きます。`MODERATOR_SUBS` に同じ ID を入れるとモデレーターになり、`/admin` を開けます。`cloudflare.config.ts` がこの変数を宣言するのは `cf dev` のときだけなので、デプロイした Worker には渡りません。

- リリースの準備は変換用のコンテナで音声を変換するので、Docker を起動しておく必要があります。
- デプロイ先で 1 分ごとに動く cron は、ローカルでは自動で動きません。`curl "http://localhost:8788/cdn-cgi/handler/scheduled"` で実行します。
- 公開したファイルは、`USER_CONTENT_ORIGIN` のないデプロイと同じく、Registry 自身のホストから配信されます。

## データベース

`pnpm db:generate` は `src/db/schema.ts` からマイグレーションを書き出します。`pnpm db:migrate:local`、`db:migrate:preview`、`db:migrate:production` で適用します。

## テスト

`pnpm test --project @be-music/app-registry` は、workerd の D1（Miniflare）と偽の Accounts を使って API をテストします。
