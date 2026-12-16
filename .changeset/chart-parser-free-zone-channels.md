---
'@be-music/chart-parser': patch
---

Read KaleidBeat's bmson `free_zone_channels`: a zone on the scratch lane (`x` 8, or 16 for the 2P side) becomes `SG` / `SI` FREE ZONE objects from `y` to `y + l` (one beat without `l`), zones that overlap or touch on one side are merged, and the entry's `name` sound plays as a BGM object at each zone's start. The field was kept in the document only.
