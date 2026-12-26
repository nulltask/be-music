---
'@be-music/skin-beatoraja': patch
---

Fix the current white and green numbers (312 / 313) ignoring `#SCROLL` and `#SPEED`. They now divide by the scroll rate at the playhead, which the chart facts carry as `scrollRateAt`, and read 0 while `#SCROLL` is zero or negative, as in beatoraja. The green number 313 also drops its fraction instead of rounding it, as beatoraja's integer division does. The variants 1312-1327 do not change.
