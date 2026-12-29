[Japanese version](./0077-bmson-judge-rank-in-fingerprints.ja.md)

# 0077: Keep the judge rank of a bmson chart apart in fingerprints

## Context

A fingerprint names a chart by how it plays, so two charts share one only when they play the same ([fingerprint specification](../fingerprint-spec.md)). The judge rank broke that rule. `#DEFEXRANK 60` in BMS and `judge_rank: 60` in bmson were both written as `{"exRank": "60"}`, but two of the rulesets give them different judgment windows ([Judging](../be-music-behaviour.md)):

- `beatoraja` reads `judge_rank` as its judgerank, and `#DEFEXRANK` as 75 % of that (70 % on 9 KEY).
- `lr2` scales the windows of `#RANK 2` by `#DEFEXRANK`, and places `judge_rank` between the windows of the `#RANK` values. The two meet only at 100.

`dx` and `plugout` give both the same windows.

A BMS chart with `#DEFEXRANK` and its bmson conversion therefore shared one Scoreboard ranking, although those two rulesets judge the bmson chart with other windows.

It also left a gap in the check of a submitted replay. A replay names the format of its chart, and the rulesets choose the windows by it. The Scoreboard compares a replay with the fingerprint document, and the document could not tell the two formats apart. A play of a BMS chart sent as one of a bmson chart passed, and was judged with wider windows.

## Decision

**The document writes the judge rank of a bmson chart as `{"bmson": v}`.** `{"exRank": v}` is left to a BMS `#DEFEXRANK`. The TOTAL already has this shape (`{"bms": v}` and `{"bmson": v}`), for the same reason.

**The document now tells whether a chart is bmson, and the Scoreboard compares that with the replay.** A replay that names the other format is refused, also when the document cannot settle the rest of the play.

The alternatives were:

- **Rename the BMS side instead**, to `{"defExRank": v}`. This changes the fingerprints of BMS charts with `#DEFEXRANK` and keeps those of bmson charts. In a collection of 8,699 charts it changes 78 rather than 41.
- **Write the format as a field of its own.** Every fingerprint would change, also those of charts the format makes no difference to.
- **Send the format beside the document.** The Scoreboard would have only the word of the player who sends it.
- **Convert `judge_rank` to the `#DEFEXRANK` that plays the same.** There is none: the conversion differs between the rulesets.

## Consequences

- The chart fingerprint and the play fingerprint of every bmson chart change. Fingerprints of BMS, LRX and BMD charts do not. The version stays `bmfp0`, the development version, whose documents may change without a new number ([ADR 0072](./0072-versions-start-at-zero.md)).
- Scoreboard scores and local replay slots of a bmson chart stay under its old fingerprint, and nothing moves them. Its new ranking starts empty.
- Local best records are kept by the chart file, so they stay. A player who sends only improved plays, which is the default, therefore sends none to the new ranking until they beat their old best.
- What the Registry has stored keeps the old fingerprint: the manifest of a published release, its chart revisions, and the chart files identified for Courses and tables. The chart still opens. Publishing the file again writes the new fingerprint into the new manifest, but not into the stored rows. Until those are computed again, looking up the new fingerprint does not find the chart, a Course resolves such a stage to the old one, and a Course cannot be published when a stage's file is stored under both. A moderator starts that computation ([Registry operations §5.3](../registry-operations.md#53-computing-fingerprints-again)). The Registry keeps no file of a chart identified for Courses and tables, so those files have to be identified again.
- A difficulty table entry whose chart file the Registry confirmed keeps pointing to the old chart until a player has sent a play under the new fingerprint and the Registry gives that fingerprint for the file. The Scoreboard asks the Registry right after that play, and once a week while its answer is still the old chart ([Be-Music Scoreboard](../scoreboard.md) section 7). An entry confirmed by players keeps pointing to the old chart until more of them have played it under the new fingerprint.
- The old fingerprint of a bmson chart is still the one of a BMS chart that differs only in writing the value as `#DEFEXRANK`. Old plays judged with the bmson windows stay on that chart's ranking.
- A BMS chart and its bmson conversion never share a fingerprint now. Before, they did only when the BMS chart used `#DEFEXRANK`, and were then judged differently.
- The player and the Scoreboard have to be released together. A bmson play sent by a player from before the change is refused, because its replay does not match the document it comes with.
