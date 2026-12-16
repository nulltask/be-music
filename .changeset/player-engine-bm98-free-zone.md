---
'@be-music/player-engine': minor
---

Judge BM98's FREE ZONE (`17` / `27`) under every ruleset instead of ignoring it: each merged zone is one note of the scratch lane beside it, judged like a KaleidBeat zone (a PGREAT when every scratch note inside it was hit, a GREAT when it was pressed, a missed POOR otherwise; full AUTO plays it PGREAT). The scratch notes inside it are not counted, and a press inside it charges no empty POOR. Replays record the zone with `zoneRule: 'bm98'`, and chart verification accepts the merged zones against the chart's `17` / `27` objects; older replays that record each object as an unjudged `freezone` note still verify and keep their results.
