[日本語版](./0061-registry-chart-subscriptions.ja.md)

# Subscribe to one chart, and ask why something is in the library

## Context

Be-Music Play keeps a chart a player tried or marked as a favourite, but the library only takes whole targets: an Artist, a Team, a Package or a Track. To add one chart from Recent, a player had to follow a whole track or creator. The Registry's "In your library" button and Play's removal dialog also need to say which subscriptions hold a chart, and nothing answered that for a single chart.

## Decision

- Add the subscription kind `chart`. Its ID is the logical chart's ID, which stays the same across the revisions of its Distribution.
- A chart's catalog (`/v0/catalogs/chart/:id`) lists the latest listed Release of the chart's Distribution, narrowed to that chart (`chartIds`). It lists nothing once that Release no longer delivers the chart. The subscription stays, but a chart no listed Release delivers cannot be subscribed to anew.
- `GET /v0/me/library/contains?type=&id=` returns each subscription that brings a target into the Account's library, oldest first. The Scoreboard forwards it at `/api/v0/library/contains`. A chart is in the library through its own subscription, its track's reasons (the track, its Artist or Team), or a Package whose current Edition selects it.
- Play lists a followed chart under its publisher, as it does a followed Track.

```mermaid
flowchart LR
  sub[chart subscription] --> dist[Chart's Distribution]
  dist --> latest{Latest Release delivers the chart?}
  latest -- yes --> entry[One entry, narrowed to the chart]
  latest -- no --> empty[Empty catalog]
```

## Consequences

- Recent and Favorites rows can offer "Add to library" for one chart.
- The removal dialog can name the subscriptions that keep a chart in the library.
- A publication change also refreshes the chart catalogs already built for the charts of that Distribution.

## Considered options

- **Subscribe to a Release and a chart (`releaseId:chartId`).** Matches Play's row ID, but stays on an old Release after each update, unlike every other subscription kind.
- **Add the chart through a Track subscription.** Brings in every other chart of the track.
