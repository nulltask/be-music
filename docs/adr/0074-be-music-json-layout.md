[日本語版](./0074-be-music-json-layout.ja.md)

# 0074: Keep each fact of a chart in one place in Be-Music JSON

## Context

Be-Music JSON ([specification](../json-spec.md)) grew field by field from the BMS and bmson parsers, and a chart came to hold the same fact several times:

- A bmson title, TOTAL and ten other values were in both `metadata` and `bmson.info`. Changing `metadata.total` to 300 made the chart play at 300 and export 100. The editor had code of its own to keep the two in step.
- A note was in `events`, `preservation.bms.sourceLines` and `preservation.bms.objectLines`. In the repository's 42 charts, `preservation` took about 70% of the JSON, which was 12 times the size of the source files.
- `bms.wavCmd` and `bms.option` repeated one entry of `bms.wavCmds` and `bms.options`.

Two boundaries were unclear as well. `preservation` was described as an aid for writing a chart back, but bar lines, fingerprints, NONSTOP and LR2 EXTRA read it. And values that preparing a chart for play computes (`wavGain`, `channel26Role`, …) sat among the values the file has.

Every version is `0` ([ADR 0072](./0072-versions-start-at-zero.md)), so the layout can change now without code that converts older documents.

## Decision

Be-Music JSON keeps its shape, shared sections beside one section per format, under three rules:

1. **One fact has one place.** A value that several formats have is in a shared section only (`metadata`, `resources`, `measures`, `events`). A value whose unit depends on the format carries the unit: `total: { value, unit }`, `rank: { value, unit }`.
2. **`preservation` is only for writing a chart back.** Without it a chart plays, judges and hashes the same.
3. **A file has what the chart says, and nothing Be-Music computed.** Prepared values are in `prepared`, on the chart and on an event, and are not saved.

A value the source left out stays absent, and the code that needs one applies the format's default. A bmson chart without `total` has no `metadata.total`, and `resolveChartTotal` reads 100% for it.

```mermaid
flowchart LR
  subgraph file["In the file"]
    shared["metadata, resources,<br/>measures, events"]
    formats["bms, bmson, lrx"]
    preservation["preservation"]
  end
  subgraph memory["In memory only"]
    prepared["prepared, diagnostics"]
  end
  shared --> play["play, judgement,<br/>fingerprints"]
  formats --> play
  prepared --> play
  shared --> writers["chart-writer"]
  formats --> writers
  preservation --> writers
```

The change lands in three steps: remove the copies, move values to the section they belong to, then separate the prepared values.

## Considered options

- **Keep the source text and derive everything else.** The smallest file and an exact round trip, but the JSON could not be edited or written by hand, and [ADR 0029](./0029-opaque-bmson-fields.md) already found that edits cannot be matched to a raw document.
- **A separate type for each format.** The compiler would keep the formats apart, but reading a title would mean handling three types, and a NONSTOP course that mixes BMS and bmson stages would have no type of its own.
- **One neutral model of lanes, notes and long-note lengths.** The easiest to read, but `#RANDOM` branches and long-note types are settled only when a chart is resolved for play, and compatibility with LR2 and beatoraja needs the original objects. `ResolvedChart` in `@be-music/chart-model` already has this role.
- **Remove the copies and stop there.** It fixes values that disagree, but leaves the last two rules broken.

## Consequences

- A Be-Music JSON file written before this change is not converted. Values that moved are not read from their old places, and a key has one spelling: the reader no longer takes the keys of a bmson document (`chart_name`, `bpm_events`) or lowercase variants.
- The Scoreboard receives course stage charts in this shape, so it and the players are deployed together.
- Fingerprints do not change. Neither do the results of a play, with one exception: `plugout` took a bmson `judge_rank` for a `#RANK` of that number, so a chart with `judge_rank: 100` was judged as EASY. It now reads the percentage, as NORMAL. A replay keeps the facts it was recorded with, so an earlier one still gives its own result.
- A bmson chart without `total` or `judge_rank` is written without them; an edited one used to gain `total: 100`.
- `rank` and `total` are objects, which skins that read `chart.metadata` directly have to follow.
