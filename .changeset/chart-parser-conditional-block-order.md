---
'@be-music/chart-parser': patch
---

Read a bmson `conditional_blocks` list in order of `y`, whatever order the document has it in, so a block listed behind a later one is evaluated on time.
