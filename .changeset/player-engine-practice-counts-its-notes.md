---
'@be-music/player-engine': patch
---

PRACTICE of a chart with FREE ZONE notes or `#CONDITIONAL` blocks no longer runs on a TOTAL that is too low. The ASSIST EASY, EASY and NORMAL gauges scale the chart's TOTAL by the notes left in the range, and the whole chart's count they scale against held notes nobody judges (FREE ZONE, the taps inside a judged zone) and those of every branch, so a range that would have cleared could fail. Both counts now come from one function. Without an `END TIME`, PRACTICE of a chart with `#CONDITIONAL` blocks also ends where the branches taken end instead of waiting for the longest one.

Under plugout rules PRACTICE also reads the TOTAL it should. A beatoraja gauge scaled it against a count that still held the notes AUTO SCRATCH plays, so a chart with many of them recovered too little. A chart without `#TOTAL`, and a bmson chart, took the TOTAL of a chart as short as the range instead of its own.
