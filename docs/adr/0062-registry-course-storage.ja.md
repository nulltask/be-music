[English](./0062-registry-course-storage.md)

# Registry のコースは ID と版で、自作コースとは別に保存する

## 背景

Be-Music Play は、追加した Registry のコースを、プレイヤーが作ったコースと同じ、コースメーカーの `.lr2crs` のレコードに保存していました。この形式には出どころを書く場所がないため、再読み込みすると Registry のコースが自作コース（MY DAN など）として並んでいました。ステージには MD5 が必要で、どの版を保存したのかも、Registry に新しい版が出たことも分かりませんでした。

## 決定

- 追加した Registry のコースは、専用の IndexedDB のデータベース `be-music-registry-courses` に保存し、発行元（Registry のオリジン）とコースの ID をキーにする。
- レコードには、版の番号、`courseFingerprint`、Registry が公開した定義をそのまま入れる。Play はレコードを読むたびに、その定義からコースを読み直す。コースメーカーのレコードと `.lr2crs` は使わない。
- 保存したコースは Registry のコースのフォルダ（EXPERT、段位認定、NONSTOP）に並べ、自作コースには入れない。
- セッションごとに一度、このページの Registry に、その Registry のコースの現在の版を問い合わせる。新しい版があれば、カーソルを合わせたときに選曲画面で示す。保存した版を置き換えるのはプレイヤーが選んだときだけで、Registry からもう一度追加しても同じように置き換わる。
- 記録は引き続きコースの fingerprint ごとに分かれるため、新しい版では記録とランキングが新しく始まる。

```mermaid
flowchart LR
  add[Registry から追加] --> store[(be-music-registry-courses)]
  store --> folders[Registry のコースのフォルダ]
  check[セッションごとの確認] --> newer{新しい版がある?}
  newer -- ある --> offer[選曲画面で示す]
  offer -- プレイヤーが更新 --> store
```

## 結果

- Registry のコースは、再読み込みしても Registry のコースのままになり、SHA-256 しかないステージも保存できる。
- この変更より前に追加したコースは自作コースとして保存されており、そのまま残る。Play は公開前なので、移行して読み直す処理は作らない。
- コースメーカーは外から来たコースを保存しなくなった。`CourseMaker.addCourse`、`isAddedCourse`、`resolveAddedCourseFolders` を `@be-music/player-browser` から削除した。

## 検討した案

- **コースメーカーのレコードに出どころの列を足して保存する。** すべてのコースを 1 つのストアで扱えるが、コースメーカーが Registry の項目を持つことになり、MD5 しか持てない `.lr2crs` が中心に残る。
- **新しい版を自動で取り込む。** 常に最新になるが、プレイヤーの記録とランキングが本人の同意なく別のコースに移る。
