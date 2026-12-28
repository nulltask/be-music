---
'@be-music/registry-schema': minor
---

Add the Be-Music Registry's shared document rules: BMS Release Manifest and BMS Library Catalog types and valibot schemas, a validator for the referential rules the schemas cannot express, Draft 2020-12 JSON Schemas, a strict JSON parser that refuses duplicate keys and lone surrogates, the RFC 8785 manifestDigest, a UUID v7 generator, and profile selection with file resolution (`selectManifestProfile`, `resolveProfileFiles`) for readers, for a whole release or one chart of it.

- A manifest's chart `format` can be `bmc` or `bmd`, for KaleidBeat's BMS charts with extension commands and with synthesizer sounds.
- Manifests and catalogs describe optional preview audio and banner files of each chart.
- A catalog entry can carry chart summaries, so clients read display metadata and identify charts before they download their files, and a catalog's target can be an Artist, a Team, a track, a Package or a single `chart`.
- `validateCatalogEntries` validates a list of catalog entries served outside a catalog page, with the checks `validateBMSLibraryCatalog` makes of a page's entries.
