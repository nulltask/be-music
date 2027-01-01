[日本語版](./0055-registry-scoreboard-bindings.ja.md)

# Connect the Registry and the Scoreboard through one typed binding each way

## Context

Be-Music Registry publishes charts, Courses and difficulty tables; Be-Music Scoreboard ranks the plays of the same charts and Courses. Both key charts by the chart fingerprint and Courses by the course fingerprint ([Be-Music Fingerprint specification](../fingerprint-spec.md)), so each knows something a visitor of the other wants: where to get a chart, and how it is played.

Each Worker already bound the other for one call. The Registry asked the Scoreboard for the chart fingerprints of Course stages it does not host (`ScoreboardCharts`). The Scoreboard passed the player's subscriptions to the Registry and read a catalog's charts for its creator page (`RegistryLibrary`). Each end declared its own copy of the other's interface. The Registry also linked the Scoreboard by deriving its host from its own, which breaks on `workers.dev`, where the hosts share no parent domain ([Services and environments](../services.md)). The [Registry specification](../registry-spec.md) left open how to look up a chart the Registry does not host.

## Decision

Keep one service binding each way, through the entrypoints that exist, and widen them to what the public pages need:

- **The Registry asks `ScoreboardCharts`** for chart fingerprints by file hash (`chartFingerprints`), the chartset (BMS Search's work) a listed chart is filed under (`chartsets`), and, for each chart it has a page for, how many have played it under LR2 (`chartSummaries`, zero until the chart is listed).
- **The Scoreboard asks `RegistryLibrary`** for the public tracks that deliver a chart (`chartTracks`), the newest public Release of a chart as a catalog entry the web player can list (`chartEntries`), the charts that files it has read are, by file hash (`chartFiles`), the published Courses with a course fingerprint (`coursesByFingerprint`), the difficulty tables the Registry publishes (`publishedTables`), and those tables' files (`fetch`, limited to `/tables/{slug}/`, `header.json` and `data.json`), besides the subscriptions and `chartStatsPage`.

```mermaid
flowchart LR
  subgraph Registry
    RL[RegistryLibrary]
    RP[Pages]
  end
  subgraph Scoreboard
    SC[ScoreboardCharts]
    SP[Pages and cron]
  end
  RP -- chartsets, summaries, hashes --> SC
  SP -- tracks, chart files, Courses, tables --> RL
```

The calls that name a track, a Course or a difficulty table answer only what the answering Worker's public pages already show: a provisional chart, an unlisted, private, held or taken-down Release, and a suspended Publisher stay out. Two calls answer more. `chartFiles` leaves out only private, held and taken-down Releases, and also answers from the files identified for Courses and tables. `chartSummaries` answers zeros for a provisional chart. `@be-music/registry-schema` declares both interfaces (`RegistryLibraryAPI`, `ScoreboardChartsAPI`) and the values that cross them, so a change to one end fails to type-check at the other. Calls take at most `MAX_BINDING_FINGERPRINTS` chart fingerprints and drop malformed ones (`bindingFingerprints`). A call by file hash takes at most `MAX_BINDING_HASHES` (`bindingHashes`).

The Workers deploy apart, so a method added later is optional on the binding that calls it. A page asks through `askBinding`, which answers an empty value when the binding or the method is missing, the call fails, or it takes longer than `BINDING_TIMEOUT_MS`. A page never fails, or waits more than that, because the other Worker did not answer.

Each Worker links the other through a configured origin: `SCOREBOARD_ORIGIN` on the Registry, `REGISTRY_ORIGIN` on the Scoreboard. Without one, the link follows the request's host as before.

What each side does with the answers:

- **Scoreboard chart and course pages** list where the Registry publishes the chart or the Course, above the other sites. A chart whose plays never named it takes its title and artist from the Registry; the plays' own name comes first.
- **Registry track pages** link each chart the Scoreboard has a page for to its ranking, with its player count, and name the Scoreboard's work when the charts agree on one. Course pages link the course ranking, the LR2-placement ranking of a NONSTOP course, and each stage's chart the Scoreboard has a page for. A chart nobody has played has no page there, so it gets no link, and neither does any chart while the Scoreboard does not answer.
- **Registry tracks record the work** (`tracks.chartset_id`). An hourly sweep asks the Scoreboard about the tracks asked about longest ago and rechecks each one weekly. A draft's page shows the work and the Registry's other tracks of it. They are suggestions, as [Registry specification](../registry-spec.md) §5.2 requires: the chartset never decides a track's ownership or permissions, and no track joins another by it.
- **The Scoreboard confirms its players' chart files** by the Registry. A client only reports the hashes of the file it played, while the Registry computes the hashes and the chart fingerprint from the file, so its answer overrides the players' ([Be-Music Scoreboard](../scoreboard.md) section 7). `chartFiles` never asks the Scoreboard back.
- **The Scoreboard follows the Registry's tables** besides its fixed list, each under the id `registry-{slug}`. The hourly cron reads one stale table, reaching a Registry table through the binding, so it works while the preview's hosts are behind Cloudflare Access. It drops a Registry table the Registry no longer publishes, but only when the Registry answered the list.

## Consequences

- The Workers still depend on each other at run time. Neither depends on the other to render: each page renders without the answers, and each cron step skips what it could not ask. Deploy either first.
- `RegistryLibrary.fetch` serves only table files. A bug in its path check would expose no private data, since it runs the same public routes a visitor reaches.
- A NONSTOP course has a fingerprint per placement. The Registry stores only the intended placement's, so a Scoreboard course page of the LR2 placement does not find the Registry's Course.
- The play counts on a Registry track page are LR2's, the Scoreboard's default ruleset. A visitor reads the other rulesets on the Scoreboard.
- The Scoreboard follows the 500 oldest published tables (`MAX_FOLLOWED_TABLES`) and reads one stale table an hour, so a day covers 24 of them. More tables need a larger limit and more frequent reads.
- An hourly sweep of 20 tracks rechecked weekly covers about 3,000 tracks. A larger Registry needs a larger batch or a more frequent sweep.

## Considered options

- **Public HTTP APIs instead of bindings**: the Scoreboard's `/api/public/v0/charts/{fingerprint}` and the Registry's `/v0/charts/resolve` already exist. Calling them goes over the public network, through Cloudflare Access on the preview, and needs a request per chart, where a binding takes a page's charts at once.
- **Store each other's data**: the Registry could keep play counts and the Scoreboard track links, refreshed in the background. Pages would not wait on the other Worker, but both would show stale data and need new tables and refresh jobs. The time-limited call keeps the data fresh and bounds the wait.
- **A third Worker that both call**: it would break the cycle, but it adds a deployment for calls each Worker answers from its own D1.
