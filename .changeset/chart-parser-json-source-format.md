---
'@be-music/chart-parser': patch
---

Fix long notes missing from a Be-Music JSON chart with `sourceFormat` `json` or none: notes on the `5x` / `6x` channels disappeared, and `#LNOBJ` ends played as taps. Such a chart is now read as `bms`, with the same notes, fingerprint and exports as the same content in a BMS file. A `sourceFormat` other than `bms`, `bmson`, `lrx` or `json` is refused, where it was kept and the chart played by no format's rules.
