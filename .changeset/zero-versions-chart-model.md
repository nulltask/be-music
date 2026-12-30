---
'@be-music/chart-model': minor
---

The programs a replay records for the options of a chart are now version 0 (`CHART_OPTION_PROGRAM_VERSION`, `CHART_PLAY_OPTION_PROGRAM_VERSION`), and programs of versions 1 to 4 are no longer read.

`isLegacyChartPlayOptionProgram` and `chartVisualOptionFieldsOf` are removed, `isChartVisualOptionValue` no longer takes a version, and `CHART_CRAZY_V3_FIELDS` and `CHART_CRAZY_V3_FIELD_VALUES` are renamed to `CHART_CRAZY_FIELDS` and `CHART_CRAZY_FIELD_VALUES`.
