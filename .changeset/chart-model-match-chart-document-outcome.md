---
'@be-music/chart-model': minor
---

`matchChartDocumentOutcome` tells whether a play fingerprint document is one of the outcomes of a chart fingerprint document's `#RANDOM` / `#SWITCH` branches, from the documents alone, so a verifier without the chart file can refuse a play whose chart the claimed chart cannot resolve to. It composes at most `CHART_DOCUMENT_OUTCOME_LIMIT` (256) combinations of branches, narrowing each factor to the branches the play document fits when there are more, and answers `outcome`, `not-an-outcome` or `undecidable`.
