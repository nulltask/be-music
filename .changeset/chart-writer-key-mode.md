---
'@be-music/chart-writer': patch
---

Write `#4K`, `#6K` and `#8K` back from `bms.keyMode`, and tell apart two charts that differ only in it. In bmson the lanes of the declared keyboard are packed into a generic keyboard, and a chart with objects outside that keyboard raises a RangeError instead of losing them.
