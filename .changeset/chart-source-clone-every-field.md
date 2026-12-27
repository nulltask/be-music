---
'@be-music/chart-source': patch
---

`cloneJSON` copies every field of a chart without listing them, so a field added to a chart type is no longer left out of the copy, and it copies the warnings of a chart instead of sharing them.
