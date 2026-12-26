---
'@be-music/player-browser': patch
---

Fix the FAST / SLOW and the timing number of a beatoraja skin's judge plate on an empty POOR (空POOR), which kept showing the judgment before it. They now show how early or late the press was, as in beatoraja. The FAST / SLOW counts and the automatic judge timing do not change.

Give each judge plate its own timing number (525-527), so a judgment on the 2P side no longer changes the 1P side's number.
