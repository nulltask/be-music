---
'@be-music/player-engine': minor
---

A BAD now shows the POOR image, starts bmson `miss` events and shows `#TEXT00`, as a POOR does and as LR2 and beatoraja have it. A hit no longer ends the image and the text early, so `clear-poor-bga` goes out only for a seek; a bmson `miss` event still ends at a hit. Under `beatoraja` an empty POOR that keeps a running combo shows none (`RulesetConfig.poorBGAOnlyWithoutCombo`). The log of a play without a screen has no `state:clear` line for the image any more.
