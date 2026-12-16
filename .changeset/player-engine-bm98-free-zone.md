---
'@be-music/player-engine': minor
---

Judge BM98's FREE ZONE (`17` / `27`) under every ruleset instead of ignoring it: each zone is one note of the scratch lane beside it, a POOR when untouched, a GREAT when every hit inside it was PGREAT or GREAT and at least one inner note was hit, and a GOOD otherwise. Full AUTO and AUTO SCRATCH play it GREAT. The scratch taps inside it are not counted, and a press inside it charges no empty POOR. Replays record the zone with `zoneRule: 'bm98'`, the simulators re-judge it by that rule, and chart verification accepts the merged zones against the chart's `17` / `27` objects; older replays that record each object as an unjudged `freezone` note still verify and keep their results.
