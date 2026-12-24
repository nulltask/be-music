[日本語版](./0064-favorites-not-library-membership.ja.md)

# Keep favourites apart from the library

## Context

The built-in select screen lists favourites, and a player can mark a Registry chart they only tried. An early draft of the select list made a favourite a reason for a chart to be in the library, beside the subscriptions. The library decides which charts its levels, records and searches cover, so every reason to be in it has to be one the player can see and undo.

## Decision

- A favourite is a personal mark, as in beatoraja. It does not bring a chart into the library, and removing it takes nothing out.
- A chart outside the library can be marked. The Favorites folder lists it and can start it; the player keeps its catalog entry on the device for that (`RegistryKeptCharts`).
- Taking a chart out of the library leaves its favourite mark.

```mermaid
flowchart LR
  sub[Subscription, external source, local file] --> lib[Library]
  lib --> lists[Levels, records, searches]
  mark[Favourite mark] --> fav[Favorites folder]
```

## Consequences

- Marking a chart never changes the levels, the records or what a search finds.
- To keep a favourite chart in the library on every device, the player adds it with "Add to library".
- A favourite chart whose release is taken down stays in the Favorites folder and says why it cannot be played.

## Considered options

- **A favourite brings its chart into the library.** One action fewer, but removing the mark would either take the chart out without saying so or leave it with no reason the player can see. A chart held by both a favourite and a subscription would need both explained on every removal.
