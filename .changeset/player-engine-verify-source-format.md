---
'@be-music/player-engine': patch
---

`verifyReplayChart` refuses a replay that names bmson for a chart of another format, or another format for a bmson chart (`source-format`). The rulesets choose the judgment windows by the format, so such a replay was judged with windows its chart does not have.
