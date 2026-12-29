---
'@be-music/chart-parser': minor
---

Put the `#CONDITIONAL` blocks, branches and reversals of a resolved chart in `prepared`, and refuse a Be-Music JSON file of a prepared chart. Read without those values, it would be another chart: the objects of every `#CONDITIONAL` branch would play at once.

In `bmson.conditional.events`, each object says its branch in `bmson.conditional`, as the objects of the default branch do. An object of a Be-Music JSON file that does not is left out.
