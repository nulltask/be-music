---
'@be-music/player-engine': patch
---

End an LR2 play of a chart with `#CONDITIONAL` blocks at its negative BPM when nothing is left to sound in the branches it took. A sound in a branch the play had not taken counted as part of the song, so the play went on past the reversal until it was left. A prepared chart now names the objects of every branch (`everyBranch`) apart from the chart of the `#DEFAULT` branches (`defaultChart`), and its `resolvedChart` no longer lists objects.
