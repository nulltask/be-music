[日本語版](./0067-dx-mode-ruleset.ja.md)

# 0067: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode

## Context

The judge ruleset that follows That-Which-Must-Not-Be-Named had the id `____` and the label `????`. Neither can be read aloud, searched for or told from a placeholder, and in the Options dialog `BATTLE (????)` looks like a missing translation. `____` also names things in the code that belong to the game and to no ruleset, such as lane layouts and the DJ LEVEL ninths, so the id did not say which was meant.

The id is stored: in replays, in the browser's settings and best records, in the Scoreboard's database, and in links to ranking embeds. The glossary said that previous identifiers are neither supported nor migrated, but the Scoreboard now keeps players' records under this one.

## Decision

The ruleset is **DX Mode**. Its id is `dx`, its revision `dx/0`, and an option value it is the source of is `dx:BATTLE`. Code names use `DX` (`resolveDXGauge`). Its windows, gauges, lamps and judging rules do not change, so its revision does not either.

The game keeps its name, That-Which-Must-Not-Be-Named, where a document or a comment states a fact about the game. Code names of the game's own things that no ruleset owns keep `____`.

Read the earlier id, and never write it. `renameLegacyRuleset` (`@be-music/player-engine/ruleset`) turns a leading `____` into `dx`, alone, before a `:` or before a `/`. Every reader calls it before it checks an id:

- the replay and course replay parsers, for the ruleset, option sources, recorded options and cached results
- Play's stored settings, best records, dan ranks and last seen passings
- the Scoreboard's API, ranking embeds, event form, ruleset switch and cookie
- `bms-player --ruleset` and `--gauge`, and `bms-replay --ruleset`

The Scoreboard's database keeps the earlier id. Migrations run before the deploy, while the running Worker still looks its rows up by `____`, so a migration that rewrote them would hide every DX Mode record until the new Worker was up, and a rollback would hide them again. The columns that name a ruleset translate it instead (`rulesetText`, `packages/app-scoreboard/src/db/stored-ruleset.ts`): `dx` is stored as `____` and read back as `dx`. A hand-written query binds `storedRuleset(id)`. No row, figure, best or rank changes, and the replay files in R2 stay as they were uploaded.

ADRs written before this one say `____` or That-Which-Must-Not-Be-Named rules for DX Mode. They stay as they are.

## Consequences

- A reader from before this change rejects a replay that names `dx`, as it rejects any ruleset it does not know. Deploy the Scoreboard before Play, so that no Play build submits a ruleset its server cannot read.
- The Scoreboard's API answers `dx` where it answered `____`. A client that compares the id has to follow.
- A query on the Scoreboard's database, by hand or in new raw SQL, has to say `____` for DX Mode. `stored-ruleset.test.ts` compares each list under DX Mode with the same list under LR2, so a query that forgets it fails there.
- Rewriting the rows later stays possible, in steps that each work with the running code: read both ids, write `dx`, rewrite the rows, then drop the translation.
