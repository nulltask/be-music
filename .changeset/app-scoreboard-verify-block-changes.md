---
'@be-music/app-scoreboard': patch
---

Reject a score whose replay of a chart with `#CONDITIONAL` blocks is judged on other notes than it lists, with `replay-chart-mismatch`. An edited replay could list every note of the chart and leave some out of the ones its blocks are run on.
