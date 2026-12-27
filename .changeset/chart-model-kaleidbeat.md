---
'@be-music/chart-model': minor
---

Resolve KaleidBeat's extensions: `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` and long-note mode 4 (HLN), potion notes (`ResolvedChart.potions`, `resolvePotionRecovery`), dummy objects (`ResolvedChart.dummyNotes`; they and potions count as a use of their lane for the lane mode, in the fingerprint too), `ST` bar lines, the FREE ZONE objects `SF`–`SI` as judged zones (`ResolvedNote.judgedZone` on the zone, `zoneInner` on the scratch taps inside it; overlapping `SF` / `SH` objects merge and an `#LNOBJ` object ends a zone) and the `#OPTION` words (`resolveOptionWordFlags`, `parseOptionWordDeclaration`). `classifyExtensionChannel`, `isExtensionChannel`, `parseBMDSoundDefinition`, `isLongNoteMode` and `isCountedNote` are new exports; `countScoredNotes` counts a judged zone once and leaves its inner notes out. The fingerprint lists a potion among the mines with a negative damage and adds `playOptions.strictMine` for a chart that declares `STRICTMINE` and lists each `SF`–`SI` object among the notes under its channel; a chart that uses none of these keeps its fingerprint.

Resolve scratchless 4K, 6K and 8K keyboards with empty columns intact. Play fingerprints include their declared layouts.
