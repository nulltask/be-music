[English version](./README.md)

# @be-music/registry-schema

Be-Music Registry の文書規則を、Registry Worker、scan Container、Player で共有します。BMS Release Manifest と BMS Library Catalog の型、検証器と JSON Schema、manifestDigest、UUID v7 の生成器を持ちます。[Registry 実装仕様](../../docs/registry-spec.ja.md) §3.6・§4 と [ADR 0046](../../docs/adr/0046-registry-schema-package.ja.md) を参照してください。実行環境に依存しないパッケージです。

## manifest を読む

```ts
import { parseBMSReleaseManifest } from '@be-music/registry-schema';

const result = parseBMSReleaseManifest(new Uint8Array(await response.arrayBuffer()));
if (!result.ok) {
  // result.issues: [{ code: 'UNKNOWN_REFERENCE', severity: 'error', path: '/profiles/0/chartIds/1', … }]
  throw new Error(result.issues.map((issue) => `${issue.code} ${issue.path}`).join('\n'));
}
const { manifest, manifestDigest } = result;
```

`parseBMSReleaseManifest` は、検証の前に 8 MiB を超える文書、不正な UTF-8、BOM、重複キー、孤立サロゲートを拒否します。成功しても、プロファイルが割り当てていないアセットなどの警告が付くことがあります。`validateBMSReleaseManifest` は JSON の値を受け取り、メモリ上で組み立てた manifest に使います。カタログのページには `parseBMSLibraryCatalog` と `validateBMSLibraryCatalog` を使います。

## その他の export

- `computeManifestDigest(value)` と `canonicalizeJSON(value)`: RFC 8785 の正規形とその SHA-256。
- `bmsReleaseManifestJSONSchema(origin)` と `bmsLibraryCatalogJSONSchema(origin)`: 公開する Draft 2020-12 のスキーマ。URL と参照の規則は含まず、検証器だけが持ちます。
- `checkDistributionPath(path)`、`distributionPathCollisionKey(path)`、`checkManifestURL(url)`、`isHTTPSOrigin(url)`: パスと URL の規則。
- `createUUIDv7(unixMs, randomBytes)` と `readUUIDv7Time(uuid)`: `Date.now()` と `crypto.getRandomValues(new Uint8Array(UUID_V7_RANDOM_BYTES))` を渡します。
- `parseStrictJSON(text)`: ほかの関数が使う厳密な JSON パーサー。
- `RegistryLibraryAPI` と `ScoreboardChartsAPI`: Registry と Scoreboard の間のサービスバインディングと、そこを通る値の型。`askBinding(call, fallback)` は時間制限つきで呼び出し、`bindingFingerprints(value)` は呼び出しに渡せる譜面 fingerprint を取り出します（[ADR 0055](../../docs/adr/0055-registry-scoreboard-bindings.ja.md)）。
