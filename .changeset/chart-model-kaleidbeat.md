---
'@be-music/chart-model': minor
---

Resolve KaleidBeat's extensions, in BMS charts and in the bmson fields that stand for them:

- Long notes that end on `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ`, and long-note mode 4 (HLN), which is `ln_type` 4 in bmson.
- Potion notes: `ResolvedChart.potions` and `resolvePotionRecovery`. The `event.bmson.recovery` of a potion wins over its object value.
- Dummy objects: `ResolvedChart.dummyNotes`. The `event.bmson.t` of a dummy long note wins over the chart's long-note mode.
- `ST` bar lines, and the `#EXRANKxx` changes of a bmson chart's `judge_rank_events`.
- The FREE ZONE objects `SF`–`SI` as judged zones, those read from bmson `free_zone_channels` included: `ResolvedNote.judgedZone` on the zone, `zoneInner` on the scratch taps inside it. Overlapping `SF` / `SH` objects merge, and an `#LNOBJ` object ends a zone.
- The `#OPTION` words, also from bmson `info.options`: `resolveOptionWordFlags` and `parseOptionWordDeclaration`.
- The mine damage of a `.bmd` chart, which is in base 62. `resolveLandmineDamageBase` gives the base of a chart's mine damage, `36` for every other chart, `#BASE 62` included.
- `#MAKER`: `resolveBMSSubartist` reads a BMS chart's `#SUBARTIST` and falls back on it.

`classifyExtensionChannel`, `isExtensionChannel`, `parseBMDSoundDefinition`, `isLongNoteMode` and `isCountedNote` are new exports. `countScoredNotes` counts a judged zone once and leaves its inner notes out.

Potions and dummy objects count as a use of their lane for the lane mode, in the fingerprint too. The fingerprint lists a potion among the mines with a negative damage and each `SF`–`SI` object among the notes under its channel, and adds `playOptions.strictMine` for a chart that declares `STRICTMINE`. A chart that uses none of these extensions keeps its fingerprint.

Resolve the scratchless keyboards that `#4K`, `#6K` and `#8K` declare, with empty columns intact. Play fingerprints include their declared layouts.
