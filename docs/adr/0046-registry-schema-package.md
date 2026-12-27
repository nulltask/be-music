[日本語版](./0046-registry-schema-package.ja.md)

# Share the Registry's document rules in @be-music/registry-schema

The Be-Music Registry publishes two JSON documents, the BMS Release Manifest and the BMS Library Catalog ([Registry specification](../registry-spec.md) §3.6, §4). Three runtimes read or write them: the Registry Worker assembles and serves them, the scan Container checks what it extracts, and the player reads them before it downloads anything. If each kept its own rules, a manifest one accepts could fail in another, and the manifestDigest would differ with the serializer. (The scan was later built into the Registry Worker, so no Container uses the package.)

The types, the validator, the JSON Schemas, the RFC 8785 canonicalization with the manifestDigest, and a UUID v7 generator live in one runtime-neutral package, `@be-music/registry-schema`:

- **One source of truth**: the valibot schemas define the documents. The TypeScript types are inferred from them, and the public JSON Schemas (Draft 2020-12) are generated from them with `@valibot/to-json-schema`, the same library the Scoreboard uses. The types and the JSON Schema cannot drift apart.
- **Two layers of rules**: the schemas hold shapes, patterns, lengths and ranges. The validator adds what JSON Schema cannot say: the path and URL rules, unique ids, references between charts, profiles, bundles and source files, the rights, and the capability dictionary. A document that passes the JSON Schema can still fail the validator.
- **Strict reading**: documents are parsed with a strict JSON parser that refuses duplicate keys and lone surrogates, which `JSON.parse` accepts, so the digest of a document is well defined.
- **Runtime-neutral**: the package imports no Node built-in and reads no clock or random source. `createUUIDv7` takes the time and the random bytes as arguments. It is on `runtimeNeutralSources`.

```mermaid
flowchart LR
  schema["registry-schema"] --> worker["Registry Worker"]
  schema --> container["scan Container"]
  schema --> player["app-play"]
```

The name follows the family prefixes (`chart-*`, `player-*`, `skin-*`): `registry-*` holds the Registry's shared code, and later Registry packages join it. The package is private until a consumer outside the repository needs it.

## Considered options

- **`chart-package`**: reads as part of the chart layer, but a manifest also carries rights, publishers and delivery profiles, which the chart packages know nothing about.
- **`service-registry`**: `service-*` holds code the web services share (avatars, the OIDC client, the theme). The player also reads manifests, so the prefix would mislead.
- **Hand-written interfaces next to the schemas**: closer to the specification's text, but two definitions to keep in step. The inferred types are checked by the tests against a sample manifest instead.
- **`canonicalizeJSONValue` of `@be-music/chart-model`**: already RFC 8785, but it accepts lone surrogates, and depending on the chart model for a digest would pull the chart layer into every Registry consumer.
