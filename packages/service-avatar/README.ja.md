[English version](./README.md)

# @be-music/service-avatar

Dashboard、Scoreboard、Registry で、画像シグネチャの判定、アップロード上限、画像内容から算出する保存キー、自動生成の SVG アバターを共有します。アバターの URL と永続化は各サービスが担当します。

自動生成のアバターはターンテーブルの絵で、配色とリングの角度をアカウントやチームの ID から決めます。ハンドルを変えても絵は変わりません。絵の描き方を変えるときは、`GENERATED_AVATAR_VERSION` も変えてください。各サービスはこの値をアバターの URL に付けていて、URL が変わらないとキャッシュに古い絵が残ります。
