---
'@be-music/chart-source': minor
---

`cloneJSON` copies the warnings of a chart instead of sharing them with the copy. It copies every field of a chart without listing them, so a field added to a chart type is not left out.

Add `cloneEvents`, which copies a list of events as `cloneJSON` copies those of a whole chart, for callers that need only the events.
