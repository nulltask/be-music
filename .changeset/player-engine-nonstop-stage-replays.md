---
'@be-music/player-engine': patch
---

Fix the stages of a NONSTOP course replay. A run played with GOOD2BAD, GREAT2BAD or HELLJUDGE was saved with stages that left the chart's options out, so the replay could not be opened again. After a negative BPM the stages were judged differently from the run, and their changes of options, view and tempo stayed on the clock of the whole course. The replay of a BMD stage now says that its chart is a `.bmd` file (`chart.bmd`). Every field of a replay now has a rule for what a stage keeps of it, and a field without one does not compile.
