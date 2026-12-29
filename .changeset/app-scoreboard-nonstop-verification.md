---
'@be-music/app-scoreboard': patch
---

Refuse a NONSTOP course run whose replay does not carry the chart it was played on. The server rebuilds the stitched chart from the stage charts, but compared only its fingerprint, so a replay edited after the play could leave notes out, widen the judge rank or raise the TOTAL and still be ranked. The notes, judge ranks, TOTAL and format are now compared as a single play's are (`replay-chart-mismatch`), a gauge or combo carried in is refused (`course-carry-in-mismatch`), and a run that passes is stored as `L5`.
