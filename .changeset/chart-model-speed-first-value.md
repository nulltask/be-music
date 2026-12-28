---
'@be-music/chart-model': patch
---

Read `#SPEED` as Bemuse and beatoraja 0.9.0 do: the first keyframe's value holds from the start of the chart, and a negative value counts instead of being ignored. The chart and play fingerprints of a chart whose first `#SPEED` comes after the start with a value other than 1, or that has a negative one, change with it. Every other fingerprint stays the same.
