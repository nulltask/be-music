---
'@be-music/chart-audio-renderer': minor
---

`bms-audio-render` refuses an unknown option, a missing or invalid value and a third file instead of rendering without them. `--sample-rate 44.1` or `--tail 2s` used to be cut to a number or read as `NaN`.
