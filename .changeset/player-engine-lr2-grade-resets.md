---
'@be-music/player-engine': minor
---

Fix the play options an LR2 GRADE course leaves on. `resolveLR2GradeCoursePlaySettings` and `resolveCourseStagePlaySettings` now also turn off the BATTLE mode, EXTRA MODE, GAMBOL, ADD NOTES, LOUDNESS and the note effects, as LR2 does when such a course starts. They reset only the settings they are given, so a host can pass any part of its options. ADD MINES, ADD LONGNOTES and SUPERLOOP stay on, as in LR2.
