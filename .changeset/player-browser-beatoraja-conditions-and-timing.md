---
'@be-music/player-browser': patch
---

Show a beatoraja skin's element only while both its `op` codes and its `draw` hold, as beatoraja does. A `draw` replaced the `op` codes, so a skin whose judge words have a `draw` showed every word at once, and before the first judgment too.

Move the average of a beatoraja skin's hit error meter for a press alone. Each missed note counted the last press again and pulled the average towards it.
