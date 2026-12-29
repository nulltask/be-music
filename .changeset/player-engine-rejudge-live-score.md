---
'@be-music/player-engine': patch
---

Judging a replay again under the ruleset it was played with gives the EX score of the live play in two more cases:

- With LR2's EXTRA MODE, which can put two notes on one lane at one time, when ADD LONGNOTES or an ADD long-note modifier made the second of them a long note. The replay listed the long note first, although the play had judged the tap first. A replay now lists the two in the order the play judged them in.
- On a chart with `#CONDITIONAL` blocks where the tempo of a branch goes on behind the next block, when LR2's ADD LONGNOTES ended a long note during a STOP or ADD MINES placed a mine there. The play cut the long note down to its head and moved the mine to the start of the STOP, while the replay kept both where the option had put them. They now stay there in the play too.
