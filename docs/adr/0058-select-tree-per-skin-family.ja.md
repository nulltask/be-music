[English](./0058-select-tree-per-skin-family.md)

# 選曲リストの木をスキン系統ごとに組む: Built-in は分類、LR2 と beatoraja は参照実装の木

## 背景

選曲リストは、どのスキンでも 1 つの木でした。取り込んだフォルダ、Bemuse サーバー、コースのフォルダ、Be-Music Registry フォルダです。Registry のリリースは Registry フォルダの下に、それを並べた経路（Artist、Package）ごとに 1 か所ずつ入り、リンクで開いたリリースはそのアーティストの下に入りました。そのため同じリリースが 2 つのフォルダに出ることがあり、譜面を探すにはどの経路で入ったかを知っている必要がありました。

LR2 と beatoraja はそれぞれ独自の選曲リストを定め、スキンは独自のバー種別で描きます。Be-Music はそれに従います（[参照実装との互換](../../AGENTS.md)）。どちらにも Registry の概念はありません。Built-in スキンは Be-Music 独自のものなので、その一覧は、譜面を探すときの考え方に合わせて自由に組めます。

## 決定

スキン系統ごとの選曲方針（`SelectPolicy.layout`、`packages/player-browser/src/session/select/select-policy.ts`）が木を選びます。

- **Built-in**（`layout: 'categories'`）: ルートに固定の分類フォルダを次の順に並べ、中身があるときだけ出します（ライブラリは常に出します）。Be-Music Registry、ライブラリ、お気に入り、最近、挑戦、ライバル、レベル、難易度表、コース、記録、追加元（パッケージ、クリエイター、フォルダとサーバー）です。`buildLibraryCategories`（`@be-music/player-scene-model`）が、ライブラリ、お気に入り、記録と、ホストが渡すもの（`LibraryCategorySources`）から組みます。Be-Music Registry に入るのは Registry で試せるものだけで、ライブラリに追加したリリースは追加元のパッケージとクリエイターに入ります。
- **LR2 と beatoraja**（`layout: 'folders'`）: これまでの木のままです。Registry フォルダも、それぞれのバー種別と検索の範囲も変えません。

どちらの木も同じ行から作るので、譜面はどちらでも同じ行 ID を持ちます（[ADR 0059](./0059-registry-chart-row-id.ja.md)）。一方の木から他方へ持ち越した位置は、保存したフォルダがなければ、フォーカスしていた行のキーで探します（`locateLibraryEntry`）。

```mermaid
flowchart TD
  rows[ライブラリの行] --> policy{スキン系統}
  policy -- Built-in --> cat[分類フォルダ]
  policy -- LR2 / beatoraja --> tree[参照実装の木]
```

試遊しただけの譜面（リンクで開いたリリース、コースの足りないステージ）は、Built-in の画面ではライブラリとレベルに入れず、記録にはランプが付いてから入れます。試遊のたびにライブラリの件数が変わらないようにするためです。最近と検索には出ます。

## 結果

- 譜面は、それを並べるすべての分類に出ます（たとえば Package とその作者）。1 つのフォルダの中では 1 行です。
- Built-in スキンのフォルダのバーには、分類の種類ごとのアイコンが要ります（`@be-music/player-ui` の `folder-icon.ts`）。
- LR2 と beatoraja の画面で Registry をどう見せるかは、Built-in の形が固まってから決めます。それまでは、Registry フォルダの 2 つのフォルダに同じリリースが出ることが残ります。
- 分類の名前は利用者の言語に従うので、位置はラベルでたどり、そのあとフォーカスしていた行のキーで探します。

## 検討した選択肢

- **全系統で 1 つの木。** コードは 1 本で済みますが、LR2 と beatoraja の画面を参照実装から離すか、Built-in の画面を譜面の出どころ別のままにするかのどちらかになります。
- **Built-in の画面に分類ビュー（MUSIC / COURSE のタブ、キーモードの文脈）を設ける。** 3 系統が共有するフォルダのモデルから外れ、保つカーソルも倍になります。
