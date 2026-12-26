---
'@be-music/chart-editor': patch
---

An exported BMS chart that declares `#CHARSET Shift_JIS` came out garbled, since the file is written as UTF-8. Its `#CHARSET` line now says so.
