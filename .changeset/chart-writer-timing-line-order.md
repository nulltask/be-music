---
'@be-music/chart-writer': patch
---

Writing an edited chart as BMS puts the `#RANDOM`, `#SWITCH` and `#CONDITIONAL` branches last. A measure length, BPM, STOP, SCROLL or SPEED object of a branch that a later line of the chart replaces is now left out, so that it does not take effect when the file is read again.
