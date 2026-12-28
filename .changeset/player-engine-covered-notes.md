---
'@be-music/player-engine': patch
---

Stop judging the notes that a long note of their lane covers, which nobody holding the long note could press. In BMS they are gone, as in LR2; in bmson their sounds play in the background, as in beatoraja. The branches of `#CONDITIONAL` blocks decide it as if they were written in place.

A replay recorded before plays and re-judges with the notes it holds, but does not match its chart when it is checked against it (`verifyReplayChart`). A NONSTOP course leaves out such notes of each stage (stitching rule version 9); replays of earlier versions stitch as they did.
