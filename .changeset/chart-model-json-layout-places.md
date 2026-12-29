---
'@be-music/chart-model': minor
---

Read the bar lines, STOP lengths and `#WAVxx` order of a chart without its `preservation`, so a chart whose source text was dropped keeps its fingerprint.

- Add `createBmsonLinePulses`, the positions of a bmson chart's bar lines, from its measures.
- Add `listWAVDeclarations`, `keepWAVDeclarations` and `mergeBranchWAVDeclarations` for the order of the `#WAVxx` lines.
- Add `readLR2ObjectKind`, what LR2 takes the objects of a channel for.
