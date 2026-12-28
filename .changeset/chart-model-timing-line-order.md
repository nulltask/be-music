---
'@be-music/chart-model': minor
---

Of several BPM, STOP, SCROLL or SPEED objects at one position, the one of a `#RANDOM` or `#SWITCH` branch always counted, even when a line of the chart stood below it. `compareEvents` and `sortEvents` now put them in the order of their lines (`bmsLineOrder`), so the later line counts as in LR2 and beatoraja. The length of a measure (`02`) follows the same rule, and so do the lines of a `#CONDITIONAL` branch. The fingerprints of charts with such lines change.

Add `isFileOrderChannel`, which tells the channels this holds for, and `replacesMeasureLength`, which tells which of two lengths of a measure counts.
