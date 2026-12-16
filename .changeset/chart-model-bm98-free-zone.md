---
'@be-music/chart-model': minor
---

Resolve BM98's FREE ZONE (`17` / `27`) as judged zones: objects within 6/40 of a beat of a zone's end extend it (`FREE_ZONE_MERGE_SLACK_BEATS`), each zone is one `ResolvedNote` with `judgedZone: true` and `zoneRule: 'bm98'` (`JudgedZoneRule`, which names the objects that placed it), and the scratch taps inside it carry `zoneInner`, so `countScoredNotes` counts the zone once and leaves them out. `ResolvedNote.freeZone` is removed: read `judgedZone` instead. `isHeldLongNote` now takes `judgedZone` instead of `freeZone`. Fingerprints are unchanged.
