[日本語版](./0067-dx-mode-ruleset.ja.md)

# 0067: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode

## Context

The judge ruleset that follows That-Which-Must-Not-Be-Named had an id and a label made of punctuation only. Neither could be read aloud, searched for or told from a placeholder, and in the Options dialog the label looked like a missing translation. The code used the id in the names of lane layouts and DJ LEVEL ninths too.

The id is stored: in replays, in the browser's settings and best records, in the Scoreboard's database, and in links to ranking embeds. The glossary said that previous identifiers are neither supported nor migrated, but the Scoreboard now keeps players' records under this one.

## Decision

The ruleset is **DX Mode**. Its id is `dx`, its revision `dx/0`, and an option value it is the source of is `dx:BATTLE`. Code names use `DX` (`resolveDXGauge`). Its windows, gauges, lamps and judging rules do not change, so its revision does not either.

The game keeps its name, That-Which-Must-Not-Be-Named, where a document or a comment states a fact about the game. Code names of the game's own things that no ruleset owns, such as lane layouts and DJ LEVEL ninths, use `DX` as well (`DX_LANE_WIDTHS`, `resolveDXRankLabel`).

The earlier id and label are gone from the code, the interface and the documentation, the changelogs and earlier ADRs included. The id is spelled in one constant, `LEGACY_DX_RULESET_ID` (`@be-music/player-engine/ruleset`), for data stored under it, and in the migration `0028_legacy_long_notes.sql`, which reads rows stored under it.

Read the earlier id. `renameLegacyRuleset` (same module) turns it into `dx` at the start of a value: alone, before a `:` or before a `/`. Every reader calls it before it checks an id:

- the replay and course replay parsers, for the ruleset, option sources, recorded options and cached results
- Play's stored settings, best records, dan ranks and last seen passings
- the Scoreboard's API, ranking embeds, event form, ruleset switch and cookie
- `bms-player --ruleset` and `--gauge`, and `bms-replay --ruleset`

The Scoreboard's database keeps the earlier id. Migrations run before the deploy, while the running Worker still looks its rows up by that id, so a migration that rewrote them would hide every DX Mode record until the new Worker was up, and a rollback would hide them again. The columns that name a ruleset translate it instead (`rulesetText`, `packages/app-scoreboard/src/db/stored-ruleset.ts`): `dx` is stored as the earlier id and read back as `dx`. A hand-written query binds `storedRuleset(id)`. No row, figure, best or rank changes, and the replay files in R2 stay as they were uploaded.

## Consequences

- A reader from before this change rejects a replay that names `dx`, as it rejects any ruleset it does not know. Deploy the Scoreboard before Play, so that no Play build submits a ruleset its server cannot read.
- The Scoreboard's API answers `dx` where it answered the earlier id. A client that compares the id has to follow.
- A query on the Scoreboard's database, by hand or in new raw SQL, has to use `storedRuleset`, or the earlier id itself, for DX Mode. `stored-ruleset.test.ts` compares each list under DX Mode with the same list under LR2, so a query that forgets it fails there.
- The exported names with the earlier id in them change (`resolveDXRankLabel`, `usesDXLaneWidths`), and a skin or a host that imports one has to follow.
- Rewriting the rows later stays possible, in steps that each work with the running code: read both ids, write `dx`, rewrite the rows, then drop the translation.
