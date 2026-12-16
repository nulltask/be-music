---
'@be-music/chart-parser': patch
---

Read KaleidBeat's bmson fields for its BMS channels: `text_events`, `judge_rank_events` and `speed_events` become `#TEXTxx`, `#EXRANKxx` and `#SPEEDxx` objects, and `potion_notes`, `dummy_notes`, `dummy_mine_notes` and `dummy_potion_notes` become potion and dummy objects on the lanes their `x` names, a potion keeping its exact `recovery` on `event.bmson.recovery`. The fields stay in the document, so a bmson chart is written back with them.
