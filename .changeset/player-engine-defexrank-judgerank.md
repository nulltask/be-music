---
'@be-music/player-engine': patch
---

Under the `beatoraja` ruleset, the judge windows of a chart with `#DEFEXRANK` were slightly wider than in beatoraja when its conversion to a judgerank left a fraction: `#DEFEXRANK 50` on 7 KEY judged at 37.5 instead of 37. The fraction is now dropped, as in beatoraja, and a judgerank that comes to 0 (`#DEFEXRANK 1`) is read as 100.
