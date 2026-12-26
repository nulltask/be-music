---
'@be-music/player-browser': patch
---

Make courses and RANDOM MIX draws from charts that declare `#4K`, `#6K` or `#8K`, or a generic bmson keyboard. Their key count was not read as a number, so a course took no second chart. A bmson chart that uses only some of its lanes now counts by the keyboard its `mode_hint` names, as the key filter lists it.
