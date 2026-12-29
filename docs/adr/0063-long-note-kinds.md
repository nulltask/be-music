[日本語版](./0063-long-note-kinds.ja.md)

# A judge ruleset never changes a long note's kind

Status: superseded in part by [ADR 0076](./0076-replay-one-place.md): the field is `play.rules.longNotes` now. Also superseded in part by [ADR 0072](./0072-versions-start-at-zero.md): a replay records `play.longNoteSemantics: 0`. One without the field is refused, so the conversion for older replays and the Scoreboard's `legacy-long-notes` outcome are gone.

## Context

The judge ruleset decided how a chart's long notes played. `lr2` played every one as an LN, and `dx` and `plugout` played every one as a CN or HCN. The same chart therefore asked for other inputs, yielded another number of judgments and scored out of another total under each ruleset, and an explicit `#LNMODE` or `#HLNOBJ` was dropped without notice. A player who wanted another kind could only get it by changing every other judge rule too.

LR2, That-Which-Must-Not-Be-Named and plugout each know only their own kind, so none of them says how its windows should judge another.

## Decision

A long note has one meaning. Four parts each have one job:

```mermaid
flowchart TD
  src["Source (BMS / bmson / BMD)"] --> canon["Canonical chart<br/>each note's own kind"]
  canon --> opt["Play options<br/>LN MODE, modifiers, Long Note Override"]
  opt --> eff["Effective chart"]
  eff --> behave["Note behaviour<br/>by kind"]
  behave --> rules["Judge ruleset<br/>windows, score, gauge"]
```

- **The chart decides the kind.** The order is the end object (`#CNOBJ`, `#HCNOBJ`, `#HLNOBJ`) or a bmson note's `t`, then `#LNMODE` or `ln_type`, then the chart's `charatbeatHDX:LONGMODE` option, then LN MODE, then the format's default, LN. No ruleset takes part.
- **The kind decides the transitions**, under every ruleset:

  | Kind | Judgments | Tail judged | Gauge ticks while it passes | Let go early                               |
  | ---- | --------- | ----------- | --------------------------- | ------------------------------------------ |
  | LN   | 1         | No          | No                          | Settles the note, by the ruleset's LN rule |
  | CN   | 2         | Yes         | No                          | Judges the tail                            |
  | HCN  | 2         | Yes         | Yes                         | Judges the tail; the ticks go on           |
  | HLN  | 1         | No          | Yes                         | Costs no judgment; the ticks go on         |

- **The ruleset evaluates.** It may read the kind to pick a window or a value. It may not change it, drop a judgment or add one, except that a rule it owns may settle a tail early: under `dx` and `plugout` a BAD or missed head still takes the tail with it.
- **What a ruleset's source does not define is supplied, not converted.** The order is a value of the ruleset's own, then one shared by the rulesets, then the kind's source specification:

  | Ruleset     | Supplied                                                                                                                                                                                                                                                                              |
  | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `lr2`       | CN, HCN: a head and a tail each judged on LR2's windows, the head with a late BAD. A press while one is held is an empty POOR. A scratch one is a back-spin scratch, as beatoraja's. HCN, HLN: the shared tick, every 200 ms, half a GREAT up and half a BAD down on the gauge in use |
  | `beatoraja` | HLN only: one judgment, and the HCN tick                                                                                                                                                                                                                                              |
  | `dx`        | LN: one judgment, the worse of the head and the release, as beatoraja's. HLN: one judgment, with the ruleset's own HCN tick                                                                                                                                                           |
  | `plugout`   | LN: as `dx`. HCN, HLN: the tick `dx` uses                                                                                                                                                                                                                                             |

  These make a play possible. They do not reproduce a game, since none plays that combination **[I]**.

- **Long Note Override** is a play option: AUTO (the default) keeps the chart's kinds, and FORCE LN, FORCE CN and FORCE HCN play every judged long note as that kind. It works on the effective chart after the other modifiers, gives the same notes under every ruleset, and leaves the chart and its hashes alone. A play it changed keeps no record, as it is no longer the chart's own.
- **LN MODE** fills in the kind of a chart that names none under every ruleset, not only beatoraja's.
- **TOTAL and the note count** follow the judgments the effective chart yields.

### NONSTOP courses

A NONSTOP course is played as one stitched chart, but the order above holds for each of its stages: the chart, then the course's `ln` / `cn` / `hcn` constraint, then LN MODE. The stitched chart therefore says which of its long notes have a kind and leaves the others without one, and LN MODE fills in only those.

It did not at first. A course stitched as BMS named no kind at all, so LN MODE turned the LNs that `#LNMODE 1` or the `ln` constraint asked for into charge notes. Each charge note counts twice, so the course had a higher EX-SCORE total than its charts allow. A course stitched as bmson named LN for every note its stages left open, and LN MODE did nothing.

The kinds are part of the stitched chart, not of the replay format, and the play fingerprint does not tell an LN the chart names from one it does not. A replay keeps recording the kind each note was played in. The Scoreboard holds those to the chart it rebuilds, so it refuses a NONSTOP replay recorded while LN MODE changed notes that have a kind. Results already stored stay. Such a replay still opens in the player, which stitches the course again: where its stages differ in the kind they have, or the course is stitched as bmson, its notes play in the corrected kinds, and the result can differ from the recorded one. There is no conversion while versions are 0 ([ADR 0072](./0072-versions-start-at-zero.md)).

### Replays

A replay records `play.longNoteSemantics: 1`, the kind each note was played in, the kind it had before an override, and the override itself. A replay without `longNoteSemantics` is from before this decision. It is read through the conversion its ruleset made then, which lives at the replay boundary (`replay/legacy-long-notes.ts`) and nowhere else, so it keeps its result. There is no option to play that way.

### Scoreboard

An old replay judged by a converting ruleset counts other judgments than a play of the same chart today, so the two cannot share a ranking. The Scoreboard keeps such a result with the outcome `legacy-long-notes` and leaves it out of rankings and personal bests. Migration 0028 marks the results already stored and rebuilds the bests they set. The figures stay.

## Consequences

- An explicit CN or HCN now has two judgments under `lr2`, and a plain LN one under `dx` and `plugout`. Scores, TOTAL-based gauges and EX-SCORE totals of those charts differ from before.
- Nearly every stored `dx` result on a chart with long notes leaves its ranking, since most charts are plain LN charts. The same plays stay ranked under `lr2` and `beatoraja`.
- The stored HLN results the migration cannot tell apart, on a chart whose HLNs come only from `#HLNOBJ`, stay as they are: under `lr2` they have the same note count as today.
- A player who wants charge notes under `dx` picks FORCE CN, or CHARGE NOTE in LN MODE for charts that name no kind.
- A new ruleset has to supply parameters for all four kinds. `RulesetConfig` requires the tick, so leaving it out is a type error.

## Considered options

- **Keep the conversion behind a compatibility mode.** Old scores would stay comparable, but the meaning of a chart would again depend on a setting, and every feature would have to handle both.
- **Re-judge old replays by the new rules.** One ranking for all, but a result would change under the player: an input made for an LN has no meaningful release for a tail.
- **Delete the old results.** Simpler, but the plays were honest, and their figures are still right for what was played.
