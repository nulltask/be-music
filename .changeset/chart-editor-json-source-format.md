---
'@be-music/chart-editor': patch
---

Fix long notes missing from a chart started with `createBlankJSON` or `bms-editor init`, on the `5x` / `6x` channels and by `#LNOBJ`, and from its BMS and bmson exports. A blank chart is now a BMS chart (`sourceFormat` `bms`), and a chart file saved earlier with `json` is read as one.
