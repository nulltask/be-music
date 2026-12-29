[日本語](./0019-source-qualified-option-values.ja.md)

# 0019: Option values name their source; replays re-judge by declared rules

Status: superseded in part by [ADR 0072](./0072-versions-start-at-zero.md): values spelled in an earlier way (`lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM`, `dx:S-RANDOM`, and bare settings saved before the qualified ones) are no longer converted, and the first stable ruleset revision is `/2`.

Play options are being lifted off the judge ruleset ([#774](https://github.com/nulltask/be-music/issues/774)). Most of them have one source, but a few names mean different things in different sources:

| Name                      | LR2                          | beatoraja                               | AC (`dx`)            |
| ------------------------- | ---------------------------- | --------------------------------------- | -------------------- |
| RANDOM                    | shuffle with randFix         | per-lane draw on Java `Random`          | LR2's, provisionally |
| S-RANDOM                  | free lane, no jack threshold | avoids jacks under 40 ms                | LR2's, provisionally |
| CONVERGE                  | concentration on one lane    | PMS jack-streak arrangement             | —                    |
| GROOVE, EASY, HARD, DEATH | LR2 gauge tables             | beatoraja gauge tables (NORMAL, HAZARD) | AC gauge tables      |
| EX-HARD, ASSIST-EASY      | —                            | beatoraja tables                        | AC tables            |

Today the judge ruleset picks which one runs. Once options and gauges can be used under every ruleset, the ruleset can no longer decide this.

BATTLE is already apart at the value level: LR2's BATTLE is stored as `TWO-PLAYER`, and `BATTLE` is beatoraja and AC's one player on both sides. Only the labels need the source.

## Decision

**A colliding value carries its source**, as `<source>:<NAME>`: `lr2:S-RANDOM`, `beatoraja:S-RANDOM`, `beatoraja:HARD`, `dx:HARD`. The source is `lr2`, `beatoraja` or `dx`; [ADR 0044](./0044-plugout-ruleset.md) later added `plugout`, with gauges and a ladder of its own.

- **Which names are qualified:** only names that two sources define with different behavior. A name only one source defines (SPIRAL, SCATTER, H-RANDOM, P-ATTACK, ...) stays bare, and a registry in `@be-music/player-engine` maps each to its source.
- **A bare colliding value is ruleset-relative:** it means "the ruleset's own". That is what every existing value means today, so existing settings, replays and Scoreboard results keep their meaning without rewriting.
  - Saved settings (the [#692](https://github.com/nulltask/be-music/pull/692) settings document) migrate once to qualified values, with the ruleset selected at migration time as the source.
  - Replays are not rewritten. A reader resolves a bare value against the ruleset it judges under.
- **The option timeline stays primitive** ([ADR 0018](./0018-replay-option-timeline.md)): a qualified value is a string. Typed engine fields (`play.gauge`, `play.randomLane`) take the same strings.
- **Skins:** LR2 and beatoraja buttons cycle their own source's values, and their labels read the bare name. Another source's value shows on a skin as that skin's nearest label (for example `beatoraja:HARD` as HARD), and is selectable from the Options dialog, which groups choices by source.

```mermaid
flowchart LR
  value["Option value"] --> qualified{"Qualified?"}
  qualified -->|"lr2:HARD"| fixed["That source's behavior"]
  qualified -->|"HARD"| relative["The judging ruleset's own"]
```

**A replay is re-judged by declared rules.** The player re-simulates a replay under its played ruleset, and the Scoreboard under every ruleset. Every option declares one of three behaviors for re-judging under another ruleset:

| Behavior  | Meaning                                                                                                                              | Options                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Recorded  | The recorded effect is replayed as is; nothing is drawn again.                                                                       | Lane arrangements (the effective chart is recorded), chart modifiers, view options, tempo |
| Carried   | The option is applied again under the target ruleset. A qualified value keeps its source; a bare value resolves to the target's own. | Gauge, gauge auto-shift, CUSTOM JUDGE (once defined per ruleset), two-player play         |
| Ruleset's | The target ruleset's own rule applies, whatever was selected.                                                                        | Judge windows, judge algorithm, long-note end windows, mine trigger, score                |

- A **bare value the target does not define** (for example a legacy `P-ATTACK` under beatoraja) makes that target's result _not simulated_, with the reason. It no longer throws, and it is never mapped to a lookalike.
- **Inputs are never synthesized.** A run that stopped at the played ruleset's failure point is re-judged only up to that point. A target under which it would have survived reports the result as _truncated_, which is not ranked.
- **An option whose cross-ruleset reading is not defined yet** is _not simulated_ under the other rulesets, instead of being dropped silently as CUSTOM JUDGE and gauge auto-shift are today.
- A change to any of these readings bumps the ruleset revision (`lr2/0`, ...), so the Scoreboard recomputes stored results from their replays.

## Consequences

- Each option in `docs/play-options.md` names its source and its re-judging behavior. A new option is not merged without them.
- The `PlayOptions` types and the replay parser accept qualified strings. A reader that predates this ADR refuses a replay with a qualified gauge (an unknown gauge type), which is the intended failure; a qualified lane value it reads as an opaque label, which is harmless because the arrangement is recorded.
- The settings migration and the "not simulated" / "truncated" outcomes are the hard-to-reverse parts. The record and Scoreboard policy for cross-source plays is decided separately in [#602](https://github.com/nulltask/be-music/issues/602).

## Amendment: implementation for RANDOM, S-RANDOM, CONVERGE and BATTLE (#774)

Implementing the decision settled four details:

- **BATTLE collides twice.** Besides LR2's two-player BATTLE (`TWO-PLAYER`), beatoraja's and AC's one-player BATTLE differ in chart support (5 / 7 / 24KEY against 7KEY) and in what a play keeps (LIGHT_ASSIST against no score saved). The one-player copy is therefore qualified as `beatoraja:BATTLE` and `dx:BATTLE`. `TWO-PLAYER` stays bare and is offered under every ruleset; under beatoraja rules, which have no two-player play, LR2's construction builds the chart and each player is judged by beatoraja's rules.
- **AC's RANDOM and S-RANDOM are qualified too** (`dx:RANDOM`, `dx:S-RANDOM`), although they run LR2's algorithm for now, so a later AC algorithm does not change what a stored value means. AC defines no CONVERGE.
- **Settings migrate as they are read.** The settings document is still at version 0, whose shape may change without a bump, so no version is added: a bare value takes the document's stored judge ruleset (LR2 when absent), and the next save writes the qualified value.
- **Skin buttons.** beatoraja's lane and `optiondp` buttons step beatoraja's own values. LR2's RANDOM buttons step LR2's own lane values, OFF, MIRROR, `lr2:RANDOM`, `lr2:S-RANDOM`, `SCATTER` and `lr2:CONVERGE` (OpenLR2's `random` 0–5), since #933; until then they stepped through every lane option. Both read another source's value by its bare name, and an LR2 button steps on from the cell of that name (a value LR2 lacks moves to OFF).

The registry is `QUALIFIED_OPTION_SOURCES` in `@be-music/player-engine/ruleset`.

## Amendment: seeds and re-judging outcomes (#933)

- **Every lane random is seeded.** The LR2 and AC algorithms draw from the side's seed through the Java `Random` port, as beatoraja's do, under every judge ruleset; the seed (0–16777215 when drawn, any Java long when entered) is recorded in `play.options.randomSeed1P` / `randomSeed2P` and can be entered and reused under every ruleset. A seed reproduces an LR2 or AC arrangement in Be-Music, not in LR2. beatoraja's mine ADD RANDOM, PMS RANDOM PLAYABLE and the long-note addition stay unseeded, as in the source. Replays and the Scoreboard still re-apply the recorded arrangement, so the seed is for reproducing a play, not for judging it.
- **Outcomes.** `rejudgeReplay` and `rejudgeCourseReplay` in `@be-music/player-engine/replay` answer `simulated`, `truncated` or `not-simulated` with a reason (`gauge`, `custom-judge`; `gauge-auto-shift` was a reason until gauge auto-shift got a reading under every ruleset, below). `simulateReplay` stays the plain simulator, which still throws on a gauge its ruleset lacks. A bare `DEATH` under AC rules is `not-simulated` outside a course, instead of being read as EX-HARD; a course stage keeps the course gauge mapping, which defines every pick but LR2's attack gauges outside LR2 and EX-HARD and ASSIST EASY under LR2.
- **Truncated** is decided by re-judging the played ruleset first: the time its survival gauge emptied (`SimulateReplayOptions.onFailure`) is where the other rulesets stop, inputs and the deadlines of later notes included. The Scoreboard stores a truncated result with `outcome = 'truncated'`, outside the personal bests, rankings and lists, and stores no row for a `not-simulated` ruleset (the submission answers it in `notSimulated`).
- **No revision bump yet.** The rulesets are still at the development revision `/0`, whose rules change without a bump ([Replays, Versioning](../replay.md#versioning)); `/1` was already written by releases before it. These readings therefore ship under `/0`, and the bump this ADR asks for applies from the first stable revision. The Scoreboard has no job that recomputes stored results yet.

## Amendment: PRACTICE and gauge auto-shift under every ruleset (#933)

- **PRACTICE** is offered under every ruleset, and the judge ruleset reads its settings. GAUGE TYPE lists the ruleset's own gauges (LR2: GROOVE, HARD, HAZARD, EASY, P.ATTACK, G.ATTACK; AC: ASSISTED EASY, EASY, NORMAL, HARD, EX-HARD; beatoraja's own list as before), and GAUGE CATEGORY stays beatoraja's. JUDGERANK is a judgerank percent on the ruleset's own table (under LR2 the `#RANK` table, where 25 / 50 / 75 / 100 are `#RANK` 0–3), and TOTAL is used as is under LR2; AC reads neither, since its windows are fixed and its gauges do not use TOTAL. A practice play still saves nothing and is never sent to the Scoreboard, so it has no re-judging behavior.
- **Gauge auto-shift is carried** under every ruleset, as the decision table above already lists it, and `gauge-auto-shift` is no longer a reason for `not-simulated`. beatoraja's policies keep their meaning, read on each ruleset's own gauge ladder (`resolveGaugeShiftLadder` in `@be-music/player-engine/ruleset`), gentlest first:

  | Ruleset   | Single play                                      | Grade course                   | EXPERT / NONSTOP course                        |
  | --------- | ------------------------------------------------ | ------------------------------ | ---------------------------------------------- |
  | beatoraja | ASSIST EASY, EASY, NORMAL, HARD, EX-HARD, HAZARD | CLASS, EXCLASS, EXHARDCLASS    | CLASS, EXCLASS, EXHARDCLASS                    |
  | LR2       | EASY, GROOVE, HARD, DEATH (LR2's HAZARD)         | GRADE, GRADE-HARD, GRADE-DEATH | COURSE-EASY, COURSE, COURSE-HARD, COURSE-DEATH |
  | AC        | ASSISTED EASY, EASY, NORMAL, HARD, EX-HARD       | CLASS, EXCLASS, EXHARDCLASS    | CLASS, EXCLASS, EXHARDCLASS                    |
  - CONTINUE needs no ladder: the emptied gauge plays on to the end.
  - SURVIVAL TO GROOVE falls back to the ruleset's default recovery gauge (NORMAL; GROOVE under LR2), from a survival gauge, outside a course.
  - BEST CLEAR and SELECT TO UNDER run the ladder in parallel; the lowest auto-shift gauge is read on it (LR2 has no ASSIST EASY, so ASSIST EASY reads as EASY), and a course starts from its gentlest course gauge, each course gauge carrying its own value into the next stage.
  - AC has no HAZARD outside a course, so its ladder tops out at EX-HARD. LR2's P.ATTACK and G.ATTACK are not on the ladder (they judge something other than a harder clear): BEST CLEAR and SELECT TO UNDER keep them alone, to the end, as CONTINUE does. Such a replay is `not-simulated` under the other rulesets anyway, for its gauge.
  - Two-player play shifts both players' gauges, so a replay of either side re-simulates the same shift.

- **Replays record the policy and the lowest gauge** (`play.gaugeAutoShift`, `play.bottomShiftableGauge`), and the result's `gauge.values` and a course stage's `play.course.carryIn.gauges` key the parallel gauges by the ruleset's own gauge ids; the simulator rebuilds the same ladder, so a replay reproduces the shift deterministically. These readings ship under the development revision `/0`, as the previous amendment explains.

## Amendment: options that sources define alike are one value

A comparison of the lane options across LR2 (OpenLR2), beatoraja and the AC / PC edition found two qualified values that do not change what is played:

- **RANDOM is one option.** LR2, beatoraja and AC all shuffle the keys once for the whole chart and leave the scratch, so every arrangement is equally likely in each. They differ only in how a draw turns into an arrangement, and Be-Music cannot reproduce LR2's random stream anyway. RANDOM is therefore bare and no longer qualified: it draws as beatoraja's `LaneRandomShuffleModifier` does (so a seed gives beatoraja's arrangement), and LR2's fixed key (`randFix`) then moves the original 1P key 1 to the chosen key outside nine-key play under every ruleset. RANDOM ignores Fixed key 2P as LR2 does. [#1093](https://github.com/nulltask/be-music/issues/1093)
- **AC's S-RANDOM is LR2's.** Both place notes one at a time without avoiding jacks; beatoraja's avoids jacks within 40 ms and stays separate. S-RANDOM is qualified only as `lr2:S-RANDOM` and `beatoraja:S-RANDOM`, and a bare S-RANDOM under AC rules reads as `lr2:S-RANDOM`. The Options dialog labels it **S-RANDOM (LR2 / DX Mode)**.
- **Older values keep working.** `lr2:RANDOM`, `beatoraja:RANDOM`, `dx:RANDOM` and `dx:S-RANDOM` read as `RANDOM` and `lr2:S-RANDOM` (`canonicalOptionValue`): saved settings migrate as they are read, and replays, which record the arrangement, are not rewritten. An LR2 RANDOM button steps OFF, MIRROR, RANDOM, `lr2:S-RANDOM`, SCATTER and `lr2:CONVERGE`; a beatoraja button's RANDOM slot is the bare RANDOM.

CONVERGE and BATTLE stay qualified: their sources define them differently. The differences the comparison found that remain are tracked in [#1076](https://github.com/nulltask/be-music/issues/1076) and [#1077](https://github.com/nulltask/be-music/issues/1077).

## Amendment: a source-qualified gauge keeps its source under every ruleset (#1171)

The decision table already lists the gauge as carried with a qualified value keeping its source; the engine implemented only the bare reading. A gauge pick now takes its source (`lr2:HARD`, `beatoraja:EX-HARD`, `dx:ASSIST-EASY`), and the pick keeps that source whichever ruleset judges the play.

```mermaid
flowchart LR
  pick["Gauge pick"] --> qualified{"Qualified?"}
  qualified -->|"lr2:HARD"| source["LR2's gauges"]
  qualified -->|"HARD"| own["The judging ruleset's own"]
  source --> play["Judged by the selected ruleset"]
  own --> play
```

- **What follows the gauge's source:** the gauge table and its TOTAL reading (LR2's integer TOTAL and default curve, beatoraja's mode tables, AC's unit), the 2 % mine floor of LR2's GROOVE and EASY, the gauge auto-shift ladder, the lowest auto-shift gauge read on that ladder, SURVIVAL TO GROOVE's fallback gauge, the course gauge the pick maps to with the value carried between stages, the rule that ends a course stage (LR2's course gauges below 2 %, a class gauge at 0), and the lamp a clear on that gauge earns.
- **What stays with the judge ruleset:** judgment windows, note selection, long-note style, mine trigger and its POOR count, the HCN tick rule, the score, the top lamp and the full-combo lamps, and LR2's rule that a course clears only with every note judged.
- **Note count.** A source's gauge scales over the number of judgments the judge ruleset issues, so a play of PGREATs still recovers the source's TOTAL. LR2's gauge under AC judging therefore counts a charge note twice, as AC judges it [I]. No reference defines this combination; it is a Be-Music composition.
- **A qualified pick names a gauge its own source's menu offers** (`resolveGaugeTypes`): `lr2:EX-HARD`, `beatoraja:P-ATTACK` and `dx:DEATH` are refused, never mapped to a lookalike. A pick qualified with the judge ruleset is that ruleset's bare gauge. PRACTICE's GAUGE TYPE took qualified picks later (see the next amendment).
- **Replays.** `play.gauge` and `play.gauge2P` hold the pick as selected. A result whose gauge is another source's names it in `gauge.source`; an absent field is the judging ruleset's own, so existing replays and results keep their meaning. A qualified pick is never a reason for `not-simulated`: `lr2:P-ATTACK` is re-judged under beatoraja and AC on LR2's P.ATTACK. A reader that predates this refuses a qualified gauge, which is the intended failure (see Consequences).
- **Hosts.** The terminal player takes a qualified pick through `--gauge`. The Options dialog lists the judge ruleset's own gauges as bare values, then the other sources' as qualified picks named with their source (`HARD (LR2)`), grouped like the lane options. A ruleset change keeps a qualified pick and resets a bare one the new ruleset lacks to GROOVE (`keepGaugePick`). Skin buttons keep their source's cells: they label a qualified pick by its gauge type and step on from it to a bare gauge. LR2's GRADE-course reset of EASY and G.ATTACK reads the gauge type and keeps the source (`beatoraja:EASY` plays on `beatoraja:GROOVE`) [I]. These readings ship under the development revision `/0`.

## Amendment: PRACTICE's GAUGE TYPE takes another source's gauge

The #1171 amendment kept PRACTICE on the judge ruleset's own gauge list, which left a gauge rule selectable everywhere but in PRACTICE: beatoraja's ASSIST EASY could not be practised under LR2 judging. PRACTICE's GAUGE TYPE now takes a source-qualified pick too (`beatoraja:ASSIST-EASY`, `lr2:G-ATTACK`, `dx:ASSISTED-EASY`), as the play's gauge pick does.

- **What follows the gauge's source:** the gauge as that source's PRACTICE builds it, its TOTAL reading of PRACTICE's TOTAL (LR2 uses it as is; beatoraja scales it by the notes left in the range for NORMAL and gentler gauges; AC reads none), GAUGE VALUE clamped to that gauge's range, beatoraja's GAUGE CATEGORY for a beatoraja gauge, and the gauge auto-shift ladder. The gauge counts the judgments the judge ruleset issues, as a qualified gauge pick does.
- **What follows the judge ruleset:** the windows and PRACTICE's JUDGERANK, and whether JUDGERANK and TOTAL are offered at all (AC rules offer neither) [I].
- **Lists.** A qualified PRACTICE pick names a gauge on its own source's PRACTICE list (`splitPracticeGaugePick`); `lr2:ASSIST-EASY` is refused. The Options dialog and the bar picker list the judge ruleset's own PRACTICE gauges as bare values, then the other sources' as qualified picks named with their source (`ASSIST EASY (beatoraja)`). A ruleset change keeps a qualified pick and resets a bare one the new ruleset lacks to its default (`keepPracticeGauge`).
- **The play's own gauge pick does not apply to PRACTICE**, which plays on its GAUGE TYPE: a pick the judge ruleset lacks (`beatoraja:ASSIST-EASY` under LR2) used to stop a practice play with a RangeError.
- A practice play saves nothing and is never re-judged, so nothing changes for replays or results.

## Amendment: a long note's kind is not a ruleset's rule

This decision listed the long-note style among the ruleset's own rules. [ADR 0063](./0063-long-note-kinds.md) takes the kind (LN, CN, HCN, HLN) out of it: the chart and the play options decide it, under every ruleset. How a kind is judged, its windows and its tick, stays with the judge ruleset. Where the text above counts a charge note twice because a ruleset judges it so, the kind is now the reason, and the count is the same under every ruleset.
