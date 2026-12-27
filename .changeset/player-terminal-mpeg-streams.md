---
'@be-music/player-terminal': patch
---

Play `.m1v` and `.m2v` BGA videos, as beatoraja does. One shipped under another extension than the chart names was not found, and an `.m2v` jumped to its last frame.

Play the BGA videos whose files time only some of their frames, as most `.mpg` and `.avi` ones do, at their own rate. A frame without a time took the place of the one before it, so up to one in three was skipped.
