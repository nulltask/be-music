---
'@be-music/player-engine': minor
---

Add `describeGauge` to `@be-music/player-engine/ruleset`. It tells whether a gauge, given by the id a play reports or by the player's pick, is a survival gauge, and which gauge of LR2 and of beatoraja it is nearest to. A ruleset's gauge tables name their gauges by the new `GaugeId`, so a gauge has to be described before a ruleset can play it. LR2's clear options now also keep the gauge of a clear on plugout's EXNORMAL and EX EASY.
