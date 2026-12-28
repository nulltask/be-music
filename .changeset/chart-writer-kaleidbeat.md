---
'@be-music/chart-writer': patch
---

Write KaleidBeat's headers and `#CONDITIONAL` blocks back, and write a `.bmd` chart in its own dialect with base-62 object IDs.

Write KaleidBeat's bmson fields back as they were read. The objects and sounds they stand for (`conditional_blocks`, `free_zone_channels` and the like) are not written to the root channels as well, and `speed_events` and `judge_rank_events` are not reported as lost.

Convert between BMS and bmson:

- `#LNMODE 4` (HLN) becomes bmson `ln_type` 4, and a bmson `ln_type` or `t` of 4 becomes `#LNMODE 4`.
- The sound on the end of a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` long note becomes the end sound (`up`) of that note in bmson.
- A `.bmd` chart's mine damage is written to bmson as read in base 62.
- `#TARGETHASH` becomes `info.target_hash`.
- A positive numeric selection BPM (`#DISPLAYBPM`, bmson `info.display_bpm`) is kept in both directions.

Changing the bmson resolution rescales conditional block positions, branch timing events and note endpoints together, and with them KaleidBeat's fields of the document itself (`text_events`, `dummy_notes`, `free_zone_channels` and the like). A long note that would collapse to a tap raises a RangeError.
