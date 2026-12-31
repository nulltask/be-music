---
'@be-music/shared-utils': minor
---

Add an option table for command-line tools to `./cli`: `parseCLIOptions` reads the arguments, `describeCLIOptions` writes the usage from the same table, and `parseCLINumber`, `cliNumberOption` and `cliPathOption` check the values. An option the table does not have, a missing or invalid value and an argument too many are errors.
