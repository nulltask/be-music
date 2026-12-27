---
'@be-music/chart-writer': patch
---

Writing a bmson chart with KaleidBeat `conditional_blocks` back no longer copies the `default` branches' objects and the branches' sounds into the root channels: the blocks go back as they were written.

Changing the bmson resolution now rescales conditional block positions, branch timing events and note endpoints together, and with them KaleidBeat's fields of the document itself (`text_events`, `dummy_notes`, `free_zone_channels` and the like). A long note that would collapse to a tap raises a RangeError.
