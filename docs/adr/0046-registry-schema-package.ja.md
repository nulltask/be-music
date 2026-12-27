[English version](./0046-registry-schema-package.md)

# Registry の文書規則を @be-music/registry-schema で共有する

Be-Music Registry は 2 つの JSON 文書、BMS Release Manifest と BMS Library Catalog を公開します（[Registry 実装仕様](../registry-spec.ja.md) §3.6、§4）。これを読み書きするのは 3 つの実行環境です。Registry Worker が組み立てて配信し、scan Container が展開した内容を検査し、Player がダウンロードの前に読みます。それぞれが規則を持つと、ある環境が受け付けた manifest を別の環境が拒否しかねず、manifestDigest もシリアライザーによって変わります。（その後、スキャンは Registry Worker の中に実装しました。このパッケージを使う Container はありません。）

型、検証器、JSON Schema、RFC 8785 の正規化と manifestDigest、UUID v7 の生成器は、実行環境に依存しない 1 つのパッケージ `@be-music/registry-schema` に置きます。

- **定義は 1 か所**: 文書は valibot のスキーマで定義します。TypeScript の型はスキーマから推論し、公開する JSON Schema（Draft 2020-12）は Scoreboard と同じ `@valibot/to-json-schema` でスキーマから生成します。型と JSON Schema がずれることはありません。
- **規則は 2 層**: スキーマは形、パターン、長さ、範囲を持ちます。JSON Schema で表せない規則は検証器が加えます。パスと URL の規則、ID の一意性、譜面・プロファイル・バンドル・ソースファイルの間の参照、権利、capability の辞書です。JSON Schema を通った文書でも、検証器で拒否されることがあります。
- **厳密な読み取り**: 文書は厳密な JSON パーサーで読みます。`JSON.parse` が受け付ける重複キーと孤立サロゲートを拒否するので、文書の digest が一意に決まります。
- **実行環境に依存しない**: Node の組み込みモジュールを import せず、時計も乱数も読みません。`createUUIDv7` は時刻と乱数のバイト列を引数で受け取ります。`runtimeNeutralSources` に含めます。

```mermaid
flowchart LR
  schema["registry-schema"] --> worker["Registry Worker"]
  schema --> container["scan Container"]
  schema --> player["app-play"]
```

名前は系列ごとの接頭辞（`chart-*`、`player-*`、`skin-*`）に合わせました。`registry-*` は Registry の共有コードを置く系列で、今後の Registry のパッケージもここに加えます。リポジトリの外に利用者が出るまでは private にします。

## 検討した選択肢

- **`chart-package`**: 譜面の層の一部に見えますが、manifest は権利、Publisher、配信プロファイルも持ち、これらを譜面のパッケージは扱いません。
- **`service-registry`**: `service-*` は Web サービスが共有するコード（アバター、OIDC クライアント、テーマ）の系列です。Player も manifest を読むので、誤解を招きます。
- **スキーマとは別に手書きの interface を置く**: 仕様の記述には近くなりますが、定義が 2 つになり、同期を保つ必要があります。代わりに、推論した型をサンプルの manifest でテストします。
- **`@be-music/chart-model` の `canonicalizeJSONValue`**: すでに RFC 8785 ですが、孤立サロゲートを受け付けます。また digest のために譜面モデルに依存すると、Registry の利用者すべてが譜面の層を読み込むことになります。
