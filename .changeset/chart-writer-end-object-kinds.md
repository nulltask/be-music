---
'@be-music/chart-writer': patch
---

A BMS chart written as bmson keeps the kind of the long notes that end on a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ`. They lost it without a report, so a CN, HCN or HLN became whatever the chart or the player's LN MODE says, usually an LN. The writer now puts the kind in the note's `t`.
