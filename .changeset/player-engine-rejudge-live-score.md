---
'@be-music/player-engine': patch
---

Judging a replay again under the ruleset it was played with gives the EX score of the live play in two more cases:

- With LR2's EXTRA MODE, which can put two notes on one lane at one time, when ADD LONGNOTES or an ADD long-note modifier made the second of them a long note. The replay listed the long note first, although the play had judged the tap first. A replay now lists the two in the order the play judged them in.
- On a chart with `#CONDITIONAL` blocks whose notes are timed again as the play takes its branches, when an option had put the end of a long note or a mine where its beat does not tell its time: LR2's ADD LONGNOTES and ADD MINES during a STOP, and these two and nanasigroove's ADDMINE with Scroll REMOVE. The play moved the object, while the replay kept it where the option had put it. It now stays there in the play too.

A replay recorded before keeps its re-judged result. When you watch one of the second kind, the objects are where the options put them, so the score can differ from the recorded one.
