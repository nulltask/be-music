---
'@be-music/app-scoreboard': patch
---

Update sql.js to 1.17.0 and read score databases with its inline WebAssembly build, since the asm.js build is deprecated. The reader is about a quarter smaller and reads a database of 50,000 scores several times faster.
