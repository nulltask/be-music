[Japanese version](./0077-bmson-judge-rank-in-fingerprints.ja.md)

# 0077: Keep the judge rank of a bmson chart apart in fingerprints

## Context

A fingerprint names a chart by how it plays, so two charts share one only when they play the same ([fingerprint specification](../fingerprint-spec.md)). The judge rank broke that rule. `#DEFEXRANK 60` in BMS and `judge_rank: 60` in bmson were both written as `{"exRank": "60"}`, but the rulesets give them different judgment windows ([Judging](../be-music-behaviour.md)):

- `beatoraja` reads `judge_rank` as its judgerank, and `#DEFEXRANK` as 75 % of that.
- `lr2` scales the windows of `#RANK 2` by `#DEFEXRANK`, and places `judge_rank` between the windows of the `#RANK` values. The two meet only at 100.

A BMS chart with `#DEFEXRANK` and its bmson conversion therefore shared one Scoreboard ranking, although the bmson chart is judged with other windows.

It also left a gap in the check of a submitted replay. A replay names the format of its chart, and the rulesets choose the windows by it. The Scoreboard compares a replay with the fingerprint document, and the document could not tell the two formats apart. A play of a BMS chart sent as one of a bmson chart passed, and was judged with wider windows.

## Decision

**The document writes the judge rank of a bmson chart as `{"bmson": v}`.** `{"exRank": v}` is left to a BMS `#DEFEXRANK`. The TOTAL already has this shape (`{"bms": v}` and `{"bmson": v}`), for the same reason.

**The document now tells whether a chart is bmson, and the Scoreboard compares that with the replay.** A replay that names the other format is refused.

The alternatives were:

- **Rename the BMS side instead**, to `{"defExRank": v}`. This changes the fingerprints of BMS charts with `#DEFEXRANK` and keeps those of bmson charts. In a collection of 8,699 charts it changes 78 rather than 41.
- **Write the format as a field of its own.** Every fingerprint would change, also those of charts the format makes no difference to.
- **Send the format beside the document.** The Scoreboard would have only the word of the player who sends it.
- **Convert `judge_rank` to the `#DEFEXRANK` that plays the same.** There is none: the conversion differs between the rulesets.

## Consequences

- The chart fingerprint and the play fingerprint of every bmson chart change. Fingerprints of BMS, LRX and BMD charts do not. The version stays `bmfp0`, the development version, whose documents may change without a new number ([ADR 0072](./0072-versions-start-at-zero.md)).
- Scores, best records and Registry entries of a bmson chart stay under its old fingerprint, and nothing moves them.
- A release the Registry has published keeps the old fingerprint of a bmson chart in its manifest until it is prepared again. The chart still opens. Until it is loaded, the player looks up its records and ranking under the old fingerprint.
- A BMS chart and its bmson conversion never share a fingerprint now. Before, they did only when the BMS chart used `#DEFEXRANK`, and were then judged differently.
- The player and the Scoreboard have to be released together. A bmson play sent by a player from before the change is refused, because its replay does not match the document it comes with.
