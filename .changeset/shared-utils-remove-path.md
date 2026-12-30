---
'@be-music/shared-utils': minor
---

`resolveFirstExistingPath` and the `./path` entry are gone. A host that reads a chart's files from disk finds them with `openChartFolder` of `@be-music/chart-model`, which follows the lookup rules the browser and the Registry use.
