---
'@be-music/player-scene-model': minor
---

Filter the song list by more key counts: `resolvePlayOptionValue` accepts the 24-key and 48-key filters and those of generic keyboards, up to the chart model's limit. `BUILT_IN_KEYS_FILTER_CYCLE` and `SUPPORTED_KEYS_FILTERS` list them, and LR2's cycle stays as it is. BMS charts that declare `#4K`, `#6K` or `#8K` are listed under that key count.
