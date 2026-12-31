---
'@be-music/chart-parser': patch
---

`bms-parse` refuses an unknown option and a `--format` it does not know instead of ignoring them, and a failure prints its message without a stack trace.
