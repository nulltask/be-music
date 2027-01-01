[日本語版](./0067-dx-mode-ruleset.ja.md)

# 0067: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode

Status: superseded in part by [ADR 0072](./0072-versions-start-at-zero.md): the Scoreboard no longer fills in older plays from their replays.

## Context

The judge ruleset that follows That-Which-Must-Not-Be-Named had an id and a label made of punctuation only. Neither could be read aloud, searched for or told from a placeholder, and in the Options dialog the label looked like a missing translation. The code used the id in the names of lane layouts and DJ LEVEL ninths too.

The id is stored: in replays, in the browser's settings and best records, in the Scoreboard's database, and in links to ranking embeds. The glossary said that previous identifiers are neither supported nor migrated, but the Scoreboard now keeps players' records under this one.

## Decision

The ruleset is **DX Mode**. Its id is `dx`, its revision `dx/0`, and an option value it is the source of is `dx:BATTLE`. Code names use `DX` (`resolveDXGauge`). Its windows, gauges, lamps and judging rules do not change, so its revision does not either.

The game keeps its name, That-Which-Must-Not-Be-Named, where a document or a comment states a fact about the game. Code names of the game's own things that no ruleset owns, such as lane layouts and DJ LEVEL ninths, use `DX` as well (`DX_LANE_WIDTHS`, `resolveDXRankLabel`).

The earlier id and label are gone: from the code, the interface and the documentation, the changelogs and earlier ADRs included. Nothing reads the earlier id. Supporting it would have kept a second name in every reader of a replay, a setting, a request and a database row.

The Scoreboard's rows are renamed instead. The migration `0029_dx_mode.sql` rewrites the ruleset, the revision, the gauge and the lane option of every play, course run, best and event. No figure, best or rank changes. It and `0028_legacy_long_notes.sql`, which runs before it and reads the same rows, are the only files besides their tests that spell the earlier id.

Migrations run before the deploy, so for the minutes in between, the running Worker looked DX Mode up by an id that no row had any more, and stored new plays under it. Its DX Mode rankings were empty until the new Worker was up. The migration can run again, so the Deploy workflow ran it once more as its last step: that renamed what was stored in between and folded the bests of those plays again. The step came last so that its failure would hold no service back. Production deployed with the migration on 2026-12-29 and the step succeeded, so it was removed, together with its script `scripts/cloudflare/d1-rerun.ts` and the package commands `db:rerun-0029:*`.

Plays of October 2026 were stored under a still older id, which `0029_dx_mode.sql` did not look for: their DX Mode results showed as missing. `0037_dx_mode_first_id.sql` renames them too and folds their bests.

## Consequences

- A replay played under the ruleset before this change, or with a gauge or a BATTLE it was the source of, no longer opens in Play or in `bms-replay`, and cannot be submitted. The files in R2 stay as they were uploaded. A replay that names the earlier id only in its lane option still opens: the lanes themselves are recorded.
- The Scoreboard's hourly backfill reads the chart file, the length and the lane option of older plays from their replays. It marks a play whose replay it cannot read as unknown, so older DX Mode plays that it had not reached yet keep an unknown length and lane option.
- Play drops a stored judge ruleset, option, best record or dan rank under the earlier id. The settings fall back to their defaults, LR2 for the ruleset, and the records start again. The Scoreboard keeps its own bests.
- A link to a ranking embed that names the earlier id answers 400, and the Scoreboard's ruleset cookie falls back to LR2.
- A reader from before this change rejects a replay that names `dx`, as it rejects any ruleset it does not know. Deploy the Scoreboard before Play, so that no Play build submits a ruleset its server cannot read.
- The Scoreboard's API answers `dx` where it answered the earlier id. A client that compares the id has to follow.
- The exported names with the earlier id in them change (`resolveDXRankLabel`, `usesDXLaneWidths`), and a skin or a host that imports one has to follow.
