[日本語版](./README.ja.md)

# @be-music/registry-schema

The document rules of the Be-Music Registry, shared by the Registry Worker, the scan Container and the player: the BMS Release Manifest and BMS Library Catalog types, their validator and JSON Schemas, the manifestDigest, and a UUID v7 generator. See the [Registry specification](../../docs/registry-spec.md) §3.6 and §4, and [ADR 0046](../../docs/adr/0046-registry-schema-package.md). The package is runtime-neutral.

## Reading a manifest

```ts
import { parseBMSReleaseManifest } from '@be-music/registry-schema';

const result = parseBMSReleaseManifest(new Uint8Array(await response.arrayBuffer()));
if (!result.ok) {
  // result.issues: [{ code: 'UNKNOWN_REFERENCE', severity: 'error', path: '/profiles/0/chartIds/1', … }]
  throw new Error(result.issues.map((issue) => `${issue.code} ${issue.path}`).join('\n'));
}
const { manifest, manifestDigest } = result;
```

`parseBMSReleaseManifest` refuses documents over 8 MiB, invalid UTF-8, a byte order mark, duplicate keys and lone surrogates before it validates. A success can still carry warnings, such as an asset a profile does not map. `validateBMSReleaseManifest` takes a JSON value, for a manifest assembled in memory. `parseBMSLibraryCatalog` and `validateBMSLibraryCatalog` do the same for a catalog page.

## Other exports

- `computeManifestDigest(value)` and `canonicalizeJSON(value)`: RFC 8785 canonical form and its SHA-256.
- `bmsReleaseManifestJSONSchema(origin)` and `bmsLibraryCatalogJSONSchema(origin)`: the public Draft 2020-12 schemas. They do not carry the URL and reference rules; only the validator does.
- `checkDistributionPath(path)`, `distributionPathCollisionKey(path)`, `checkManifestURL(url)` and `isHTTPSOrigin(url)`: the path and URL rules.
- `createUUIDv7(unixMs, randomBytes)` and `readUUIDv7Time(uuid)`: pass `Date.now()` and `crypto.getRandomValues(new Uint8Array(UUID_V7_RANDOM_BYTES))`.
- `parseStrictJSON(text)`: the strict JSON parser the others use.
- `RegistryLibraryAPI` and `ScoreboardChartsAPI`: the service bindings between the Registry and the Scoreboard, with the values that cross them, `askBinding(call, fallback)` to call one with a time limit, and `bindingFingerprints(value)` to take the chart fingerprints a call may carry ([ADR 0055](../../docs/adr/0055-registry-scoreboard-bindings.md)).
