---
'@be-music/chart-model': minor
---

Read the bar lines, STOP lengths and `#WAVxx` order of a chart without its `preservation`, so a chart whose source text was dropped keeps its fingerprint.

- Add `createBmsonLinePulses`, the positions of a bmson chart's bar lines, from its measures.
- Add `countBmsonBarLines`, which throws for more than 100,000 bar lines. A few bytes of Be-Music JSON could ask for any number.
- Add `listWAVDeclarations`, `keepWAVDeclarations` and `mergeBranchWAVDeclarations` for the order of the `#WAVxx` lines.
- Add `readLR2ObjectKind`, what LR2 takes the objects of a channel for.
