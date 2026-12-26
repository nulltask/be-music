---
'@be-music/chart-parser': patch
---

A BPM, STOP, SCROLL or SPEED object in a `#RANDOM`, `#SWITCH` or `#CONDITIONAL` branch took effect even when a later line outside the branch had one at the same position. The parser now records the order of these lines (`bmsLineOrder`), as it does for notes, so that the later line counts. The length a branch sets for a measure (`02`) had the same fault and is fixed the same way.
