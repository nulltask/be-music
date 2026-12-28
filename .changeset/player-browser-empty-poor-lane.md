---
'@be-music/player-browser': patch
---

Fix what an empty POOR (空POOR) shows:

- On a 2P lane its POOR showed on the 1P side, in a two-player play and in a one-player double play. It now shows on the lane's side.
- The judge plate of a beatoraja skin kept the FAST / SLOW and the timing number of the judgment before it. They now show how early or late the press was, as in beatoraja. The FAST / SLOW counts and the automatic judge timing do not change.
- The judge-state graph of a beatoraja skin (`judgegraph[]` type 1) turned a note not judged yet into a POOR. An empty POOR takes no note, so it leaves the graph as it was, as in beatoraja, also in the graph rebuilt after a seek.
- On a beatoraja skin it leaves the timer of a long note held on the lane running and does not light the lane's key beam.

Give each judge plate of a beatoraja skin its own timing number (525-527), so a judgment on the 2P side no longer changes the 1P side's number.
