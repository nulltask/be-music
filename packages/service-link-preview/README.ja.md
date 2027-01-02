[English version](./README.md)

# @be-music/service-link-preview

Registry、Scoreboard、Play のページのリンクプレビュー（`og:image`）に使う画像を描きます。1200 × 630 の PNG のカードで、ページの種類、タイトル、作者、いくつかの数値と、そのページのアバター、`#STAGEFILE`、`#BANNER` を載せます。Worker で描く理由は [ADR 0082](../../docs/adr/0082-link-preview-cards.ja.md) にあります。

- `.` は、カードのレイアウト（`linkCardSVG`）と、カードへのリクエストの応答（`linkCardResponse`）を受け持ちます。カードに何を載せ、誰に見せるかは各サービスが決めます。
- `./worker` は Worker で描画します。フォントと resvg を含めて約 11 MB あるので、動的な `import()` で読み込んでください。
- `./node` は Node で描画します。テストと、ビルド時に作る画像に使います。

カードには PNG、JPEG、GIF、WebP、無圧縮の BMP、SVG を載せられます。読めないファイルや大きすぎるファイルは省き、カードは描画します。

フォントは Inter Tight、Noto Sans JP、Noto Sans KR の 3 つで、`pnpm install` のときに 1 つのファイルへまとめます（`scripts/build-fonts.ts`）。どのフォントにもない文字は描画されません。

`linkCardResponse` は、描いた画像をカードの内容ごとにデータセンターのキャッシュに保存します。レイアウトを変えたら `LINK_CARD_REVISION` を上げてください。上げないと、最長 1 週間、キャッシュにある以前の画像を返します。
