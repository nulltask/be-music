---
'@be-music/player-engine': patch
---

Re-judging a replay takes 25-60% less time: an input is no longer copied to be judged, its key is worked out once per source, and a chart without `#CONDITIONAL` blocks or judged FREE ZONEs skips the lists and lookups they need.
