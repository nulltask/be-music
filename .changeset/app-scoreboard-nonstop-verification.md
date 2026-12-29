---
'@be-music/app-scoreboard': patch
---

Refuse a NONSTOP course run whose replay does not carry the chart it was played on. The server rebuilds the stitched chart from the stage charts, but compared only its fingerprint, so a replay edited after the play could leave notes out, widen the judge rank or raise the TOTAL and still be ranked. The notes, judge ranks, TOTAL and format are now compared as a single play's are (`replay-chart-mismatch`), a gauge or combo carried in is refused (`course-carry-in-mismatch`), and a run that passes is stored as `L5`.

The comparison of every play is stricter too: a mine turned into a potion, a missed note marked as the inner note of a FREE ZONE that is not there, and another judge rank or TOTAL on a chart with a negative BPM or STOP are refused. A stage chart that would take without end to stitch is refused instead of holding the request.
