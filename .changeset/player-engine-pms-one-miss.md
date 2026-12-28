---
'@be-music/player-engine': minor
---

Charge a note one miss at most on 9 KEY under the `beatoraja` ruleset, as beatoraja does. A BAD leaves its note on the lane, where a press within GOOD can still take it; a note that drew an empty POOR draws no other; and a note that drew a miss goes by without a POOR. Such plays lost more gauge and counted more BP than in beatoraja. Re-judging follows the same rule, so an earlier 9 KEY replay can get another result.

The judgments then no longer tell how many notes were judged, so summaries, frames, replay results and course results carry the count as `judgedNotes`. Hosts hear of a note that goes by without a POOR as the UI command `note-passed` (`PlayerUIPassedNote`), a judge cue and a seek's judgments mark a BAD that leaves its note (`keepsNote`), and a seek's snapshot lists the `passedNotes`.
