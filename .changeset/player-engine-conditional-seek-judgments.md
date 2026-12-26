---
'@be-music/player-engine': patch
---

A live seek past a KaleidBeat `#CONDITIONAL` block no longer judges the notes before its target. When the block took a branch other than its `#DEFAULT`, the seek brought back every note of that branch, so the taps and long notes already behind the target were missed at once and AUTO SCRATCH hit its scratches. The judge now takes the branches first and then skips everything before the target, as it does on other charts; the notes from the target on are still judged. This also covers a play that starts partway (`startAtSeconds`), a PRACTICE loop and both sides of a two-player play. AUTO play and replays still judge the chart again from its start when they seek.
