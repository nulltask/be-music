# @be-music/registry-schema

## 0.4.0

### Minor Changes

- d12b5f0: Add `chartPictures` to `RegistryLibraryAPI`, with the `RegistryChartPictures` type: the `#STAGEFILE` and `#BANNER` of a published chart, so the Scoreboard can show them in link previews.

## 0.3.0

### Minor Changes

- 9daa57e: Accept `mbm`, the format of MacBeat charts, as a chart format in the release manifest.
- 19928ff: Add the optional `missingSoundCount` to a manifest's charts: how many sounds the chart plays that its publisher released it without.

## 0.2.0

### Minor Changes

- f51e5b3: Export `RANKED_RULESET_IDS` and `RIVAL_CHART_VIEWS`, the rulesets and rival lists that Be-Music Play asks the Scoreboard for. Each side had its own list of them.
- 50c9a44: The `schemaVersion` of manifests and catalogs is `0.0.0`, and only that version is read. A catalog whose target type is `compilation`, the earlier name of a Package, no longer reads as a Package's.

### Patch Changes

- b346d96: Update valibot to 1.6.0, which checks object schemas faster and fixes several string validations.
- Updated dependencies: `@be-music/shared-utils@0.10.0`

## 0.1.0

### Minor Changes

- 697556b: Add the Be-Music Registry's shared document rules: BMS Release Manifest and BMS Library Catalog types and valibot schemas, a validator for the referential rules the schemas cannot express, Draft 2020-12 JSON Schemas, a strict JSON parser that refuses duplicate keys and lone surrogates, the RFC 8785 manifestDigest, a UUID v7 generator, and profile selection with file resolution (`selectManifestProfile`, `resolveProfileFiles`) for readers, for a whole release or one chart of it.
  
  - A manifest's chart `format` can be `bmc` or `bmd`, for KaleidBeat's BMS charts with extension commands and with synthesizer sounds.
  - Manifests and catalogs describe optional preview audio and banner files of each chart.
  - A catalog entry can carry chart summaries, so clients read display metadata and identify charts before they download their files, and a catalog's target can be an Artist, a Team, a track, a Package or a single `chart`.
  - `validateCatalogEntries` validates a list of catalog entries served outside a catalog page, with the checks `validateBMSLibraryCatalog` makes of a page's entries.
- a1d751d: Add the service binding contract between the Registry and the Scoreboard: `RegistryLibraryAPI`, `ScoreboardChartsAPI` and the values that cross them, `askBinding` to call one with a time limit and a fallback, `bindingFingerprints` to take the chart fingerprints a call may carry, and `bindingHashes` with `MAX_BINDING_HASHES` to take its well-formed file hashes.
  
  - Subscriptions name an Artist, a Team, a Package, a track or a `chart`, and `RegistryLibraryAPI` exposes their revisions and optional conditional writes.
  - The optional `libraryReasons` says which subscriptions bring a target into an Account's library (`LibraryReason`).
  - The optional `chartEntries` answers, for each chart fingerprint, the newest public Release that delivers the chart (`RegistryChartEntry`), and `chartFiles` the charts each file hash names.

### Patch Changes

- Updated dependencies: `@be-music/shared-utils@0.9.0`
