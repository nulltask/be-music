---
'@be-music/chart-writer': patch
---

`bms-stringify` refuses an unknown option and a `--format` it does not know. It used to write a BMS file for a misspelled `--format bmsn`.
