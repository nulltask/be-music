---
'@be-music/player-engine': patch
---

PRACTICE of a chart with FREE ZONE notes or `#CONDITIONAL` blocks no longer runs on a TOTAL that is too low. The ASSIST EASY, EASY and NORMAL gauges scale the chart's TOTAL by the notes left in the range, and the whole chart's count they scale against held notes nobody judges (FREE ZONE, the taps inside a judged zone) and those of every branch, so a range that would have cleared could fail. Both counts now come from one function. Without an `END TIME`, PRACTICE of a chart with `#CONDITIONAL` blocks also ends where the branches taken end instead of waiting for the longest one.
