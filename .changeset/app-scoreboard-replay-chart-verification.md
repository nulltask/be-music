---
'@be-music/app-scoreboard': minor
---

The Scoreboard checks the chart a replay carries. It refuses a replay whose notes, judge rank or TOTAL are not the ones its play document describes (`422 replay-chart-mismatch`), judged FREE ZONEs included (their lane, start, end and inner notes), and a play of a chart with `#RANDOM` whose play document is none of the chart document's outcomes (`422 play-not-a-chart-outcome`). The counts a replay reports for its long-note and mine modifiers, which decide whether it ranks as assisted, must be the changes its notes show.

A play that passes is stored at the new verification level L5, which the score page and the help explain; a new `#RANDOM` outcome reaches L4 and L5 instead of staying at L3. Plays with an option that builds another chart (EXTRA NOTE, BATTLE and the like), NONSTOP course runs, charts with a negative BPM or STOP and plays that took a `#CONDITIONAL` branch other than `#DEFAULT` cannot be compared and stay at L4.
