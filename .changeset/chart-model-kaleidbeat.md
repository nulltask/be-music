---
'@be-music/chart-model': minor
---

Resolve KaleidBeat's extensions: `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` and long-note mode 4 (HLN), potion notes (`ResolvedChart.potions`, `resolvePotionRecovery`), dummy objects (`ResolvedChart.dummyNotes`; they and potions count as a use of their lane for the lane mode), `ST` bar lines, the FREE ZONE objects `SF`–`SI` and the `#OPTION` words (`resolveOptionWordFlags`, `parseOptionWordDeclaration`). `classifyExtensionChannel`, `isExtensionChannel`, `parseBMDSoundDefinition` and `isLongNoteMode` are new exports. The fingerprint lists a potion among the mines with a negative damage and adds `playOptions.strictMine` for a chart that declares `STRICTMINE`; a chart that uses none of these keeps its fingerprint.
