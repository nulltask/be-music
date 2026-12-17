[日本語版](./0059-registry-chart-row-id.ja.md)

# Name a Registry catalog row by its release and chart, not its manifest digest

## Context

A catalog row of the Registry (a chart a subscribed catalog lists, before its file is read) had the ID `registry:<issuer>:<releaseId>:<manifestDigest>:<chartId>`. The manifest digest changes whenever the release's metadata is updated, so the row's ID changed with it, and the select screen lost what it keyed by that ID: the cursor position and the favourites.

The same release could also be loaded twice: as catalog rows, and in full when a player opened it by its own link. Both were listed, so a chart appeared twice in the Registry folder.

## Decision

- A catalog row's ID is `registry:<issuer>:<releaseId>:<chartId>` (`registryChartRowId`). A new manifest digest replaces the row's contents under the same ID.
- A chart loaded in full from a release whose chart a listed catalog row covers is not listed beside the row: the row takes its place (`RegistryCatalogCharts.withCollection`, matched by release folder and chart path, `registryChartPathKeyOf`). `listedRowOf` finds the row a loaded chart stands for, so a link puts the cursor on it.
- A row's ID never merges charts across releases. Two releases that deliver the same chart file stay two rows, as the [Registry specification](../registry-spec.md) §3.5 says; records are still kept by the chart file's SHA-256 and the chart fingerprint, apart from the row's ID.

```mermaid
flowchart LR
  link[Release loaded by link] --> key{Listed catalog row?}
  key -- yes --> row[Catalog row, same ID]
  key -- no --> own[Loaded chart]
```

## Consequences

- A cursor or a favourite on a Registry chart outlasts an update of its release's metadata.
- Favourites and cursor positions kept under the old IDs no longer match. Be-Music Play is not yet public, so none are migrated.
- A row whose release publishes a new revision shows the new metadata under the same ID; telling the player that the version changed is left to the select screen.

## Considered options

- **Keep the digest and remap favourites on each update.** Keeps an ID per version, but every consumer of the ID would have to follow the remapping.
- **Key rows by the chart file's SHA-256.** Merges releases that deliver the same file, which the Registry specification keeps apart.
