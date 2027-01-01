[English](./README.md)

# サービスのテーマ

Be-Music のサービス用の非公開スタイルと共通の Lit ビューです。ルートエントリーは、コンパイル済みのスタイル、言語のヘルパー、サービスのオリジン、表示用の型を公開します。サーバーの描画関数とテンプレートは `@be-music/service-web-theme/server`、ブラウザーのコンポーネントとテンプレートは `@be-music/service-web-theme/client` から読み込みます。サーバーエントリーはブラウザーのバンドルに含めません。`defineServiceUI()` が共通のステータス要素と現地時刻の要素を明示的に登録し、Shadow DOM が Lit の描く内容を htmx のモーフィングから隔離します。認証パネル、アカウントの表示とアバター、ヘッダーのポップオーバー、言語選択はサービス間でテンプレートを共有します。`watchInPlaceUpdates()` は、htmx による更新 1 件ごとに、開始、反映、失敗、終了をページに知らせます。サーバーが失敗したときや、応答にページの該当部分がないときは、ページを元のまま残します。`holdControls()` は、操作の実行中だけボタンや入力欄を無効にします。

`src/theme.css` は Tailwind CSS v4 と、ページが使う [Basecoat](https://basecoatui.com) のコンポーネントを読みます。使うコンポーネントは `scripts/build-css.ts` の `BASECOAT_COMPONENTS` に並べ、ビルドがその構造と Basecoat の既定スタイルの該当部分を `src/basecoat.generated.css` に書きます。Basecoat 全体を読むとコンパイル後に約 240 KB になります。一覧にないコンポーネントのクラスはスタイルが付かないので、ページで新しく使うときは一覧に足します。`pnpm --filter @be-music/service-web-theme run build:css` が `src/styles.generated.ts` を書き、`build:server` が Workers 用のサーバーエントリーをバンドルします。`prepare` はインストール時に両方を再生成します。Accounts、Dashboard、Registry はコンパイル済みのスタイルシートを使い、ページは Basecoat の class（`btn`、`card`、`input`）と Tailwind のユーティリティを使います。Worker は `SERVICE_CSS` を `SERVICE_STYLESHEET_PATH` で `SERVICE_STYLESHEET_HEADERS` を付けて配信し、ページはインラインで埋め込まずにそこへリンクします。パスに内容のハッシュが入るので、ブラウザーはファイルを 1 年間保持し、ビルドで内容が変わったときだけ新しいファイルを取りに行きます。

暗い配色はシステムの配色に従います。Scoreboard はスクリプトで `.dark` を付けますが、これらのページはコンテンツセキュリティポリシーがインラインスクリプトを拒むため、ビルドが Basecoat の暗いトークンを `prefers-color-scheme` の下に繰り返します。

非公開の寄付サイトは `src/service-theme.ts` に独自のコピーを持つため、このスタイルシートを変えるときは別途更新します。プレイヤーはスキンでステージを描き、独自のスタイルシートを組むため、システムの配色に従うこのコンパイル済み CSS は使いません。共有ヘッダは使い、ページ自体は常にダークモードです。

`renderServiceHeader` は Dashboard、Accounts、Scoreboard、Registry、Play のヘッダです。ログイン中のユーザー、その次に Play へのリンクか（`settings` を渡したとき）その位置の設定ボタン、そして English / 日本語を出します。タイトルの横に Beta バッジを一つ出します。Play は `settings` を渡し、そのボタンで Options ダイアログを開閉します。Play は `fullscreen` も渡し、設定の隣にフルスクリーンのボタンを出します。切り替えはそのページが行います。他のサービスは `playHref` を渡し、`settings` と `fullscreen` は渡しません。言語は `resolveLocale` が `?lang=`、`be-music-lang` クッキー、`Accept-Language` の順で決めます。`percentDecoded`（root と client のエントリ）はアドレスの一部やクッキーをデコードし、`decodeURIComponent` が例外を投げる壊れたエスケープには `undefined` を返します。

`skeletonTemplate({ shape, width, height })` は全サービス共通の読み込み中の表示です。文字の `line`、アバターの `circle`、ボタンやパネルの `block` を、置き換わる要素の寸法（ピクセルか任意の CSS の長さ）で出すので、内容が届いても何も動きません。これは装飾（`aria-hidden`）で、`skeletonGroupTemplate({ locale, label, content })` がひとつの領域の shimmer を `role="status"` と `aria-busy` のグループで包み、隠れたテキストで何を読み込んでいるか（既定は `読み込み中…`）を伝えます。`be-music-skeleton-fill` クラスは、要素自身の寸法と文字を保ったまま同じ shimmer をかけて文字を読めなくするもので、ボタンや文とちょうど同じ大きさの代わりになります。`src/skeleton.css` は components レイヤーでこれらを装飾するので、同じ要素のユーティリティが優先します。ページの `--foreground` を透明に混ぜるため、ライトとダークのどちらのテーマでも読め、`prefers-reduced-motion` のときは止まります。このテーマ、Scoreboard、Play が読み込みます。描画したあとでアカウントを読むページのために、ヘッダーは `accountLoading` を受け取ります。そのあいだアカウントの操作部は「Sign in」ではなく、ログイン時の操作部と同じ寸法の shimmer です。`resolveSkeleton`、`skeletonLength`、`skeletonLabel` は純関数の部分で、ルートエントリーから公開しています。

`progressTemplate({ value, max, label })` は全サービス共通の、Basecoat の進捗バー（`.progress`）です。ネイティブの `<progress>` はブラウザごとに見た目が違い、テーマにも従わないので、その代わりに淡いトラックと塗りの span で描きます。`aria-valuenow` と `aria-valuemax` を持つ `progressbar` で、`label` をアクセシブルな名前にします。`0..max` の外の値や、数えるものがないバーもトラックからはみ出しません。`resolveProgress` は純関数の部分で、ルートエントリーから公開しています。

`renderServiceFooter` は Dashboard、Accounts、Play、Scoreboard、Registry のフッタです。Dashboard、Play、Scoreboard、Registry へリンクし、今いるサービスだけはテキストにします。Accounts へは Dashboard から入ります。Dashboard へのリンクは、ヘッダーのサービス切り替えも含めて、そのホストの `/dashboard` を開きます。トップページは Be-Music の紹介です。`siteLinks` に渡した関連リンクはサービス一覧の横に並びます。リンクの `newTabTitle` にツールチップの文言を指定すると、そのリンクは新しいタブで開きます。`serviceLinksNewTab` を有効にすると、サービス一覧のリンクも新しいタブで開きます。リンクの下にはベータ版の注意書き、その下には著作権表示とビルド情報が続きます。`publicBeta` に表示言語に合わせた文言を渡すと注意書きを差し替えられます。`false` で非表示になります。Play ではヘルプにだけフッターを表示し、サービスへのリンクは新しいタブで開きます。ページのホスト名を渡すと、プレビューのサイトはプレビューの姉妹サイトへリンクします。不明なホストは、プレイヤーと同じく本番を使います。

そのビルド行には `renderBuildInfo({ builtAt, revision })` を使います。ビルド時に固定した ISO 日時と、ソースの revision を 8 桁で表示し、完全な revision は title に残します。日時はサーバーが UTC で書き、ブラウザーが閲覧者のタイムゾーンで表示します。ビルド処理が実際のチェックアウトから取得し、リクエスト処理では日時を生成しません。

`localTimeTemplate({ at, fallback, precision })` は時刻を閲覧者のタイムゾーンで表示します。サーバーは UTC の時刻である `fallback` を書くので、キャッシュしたページはどこで見ても同じです。`defineServiceUI()` を呼んだあとは、`<be-music-local-time>` がその上に現地時刻を描き、UTC の表記はツールチップに残します。`minute` と `day` は `2026-10-13 15:20` の形です。`relative` は 30 日以内なら「3 日前」の形、それより前は `day` と同じ形で、`recent` は 1 週間以内なら「3 日前」の形、それより前は `date` と同じ形です。`date` と `datetime` はページの言語か `locale` の medium スタイルで表示します。純粋な部分の `localTimePresentation` はルートエントリーから公開します。
