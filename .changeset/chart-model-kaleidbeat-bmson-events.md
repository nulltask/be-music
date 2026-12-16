---
'@be-music/chart-model': patch
---

Resolve potions, dummy objects and `#EXRANKxx` changes in a bmson chart too, so KaleidBeat's bmson `potion_notes`, `dummy_notes` and `judge_rank_events` play and are fingerprinted as their BMS objects. A potion's `event.bmson.recovery` wins over its object value, and a dummy long note's `event.bmson.t` over the chart's long-note mode.
