---
'@be-music/player-engine': patch
---

Fix the stages of a NONSTOP course replay. A run played with GOOD2BAD, GREAT2BAD or HELLJUDGE was saved with stages that left the chart's options out, so the replay could not be opened again. After a negative BPM the stages were judged differently from the run, and their changes of options, view and tempo stayed on the clock of the whole course.
