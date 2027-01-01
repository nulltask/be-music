[Japanese version](./0075-replay-unknown-fields.ja.md)

# 0075: Refuse a replay that holds a field its reader does not know

Status: superseded in part by [ADR 0076](./0076-replay-one-place.md): only `play.options` and `play.optionChanges[].values` keep open names, the versions of `play` are in `play.rules`, and a reader also refuses the values it does not know.

## Context

A replay records what a play was judged with, and every later result is computed from it. A field that says how the play was judged therefore changes the result when it is missing.

`parseReplay` and `parseCourseReplay` rebuilt the replay from the fields they knew and dropped the others without a word. The documents disagreed about this. [Replay](../replay.md#versioning) said that unknown fields are ignored, and [ADR 0072](./0072-versions-start-at-zero.md) that a reader checks the whole shape besides the number.

A dropped field gives a wrong result, not an error. When `play.customJudge` of a play with custom judge windows was given a name the reader did not know, the replay still opened. Its EX score under beatoraja's rules went from 459 to 635. The Scoreboard stores what its reader returns, so the stored replay would not have had the field either.

At version `0` the number cannot warn of this, because the format changes while the number stays.

## Decision

**A replay or a course replay that holds a field its reader does not know is refused.** This holds for every object in the file, the replays inside a course replay included. The error names the field by its path, such as `play.customJudgment: unknown field`.

**Four places keep open names.** Hosts, option sets and rulesets choose the names in `play.native`, `play.options`, `play.optionChanges[].values` and `results`. Re-judging reads none of them. An unknown name there is kept.

**Each reader lists the fields of its type.** A field added to the type does not compile until the reader lists it, so a build reads what it writes.

**A version is checked before the fields beside it.** This goes for the version of the file, for the long-note semantics and the beatoraja release in `play`, and for the stitching rules in `nonstop`. The error then names the version, not a field that came with it.

The alternatives were:

- **Go on ignoring unknown fields.** Older builds would open newer replays, and some of them with a wrong result.
- **Let the writer mark the fields that a reader must understand.** Harmless additions would stay readable for older builds. But the mark is easy to forget, and a forgotten mark brings the silent error back.
- **Warn and open the replay.** The player would see a warning, but the Scoreboard and the terminal player's re-judging would still work with a wrong result.

## Consequences

- An older build refuses a newer replay even when the added field would not have changed the result. A player page left open from before a release has to be reloaded to play a replay recorded after it.
- A reader has to be released before the writer of a new field: the Scoreboard before the player, as the deployment already orders them.
- Once the replay format is stable, every added field needs a new version. [Versioning and migration](../versioning.md#2-choosing-a-strategy) says so.
- A refused replay is not deleted. The player says why it cannot be read, and the Scoreboard answers a submission with `invalid-replay` and the field.
- This decision covers fields, not values. A known field with a value outside its list is refused only where its reader checks the value.
