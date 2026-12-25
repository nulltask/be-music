---
'@be-music/player-engine': patch
---

Fix the counts of charts with KaleidBeat `#CONDITIONAL` blocks whose branch taken holds more or fewer notes than its `#DEFAULT` branch:

- The BP of a shorter branch played to its end counted notes that were never there, and that of a longer branch given up mid-way missed some.
- An LR2 course ended FAILED after a single miss in such a stage.
- Re-judging gave an LR2 money score above 200000 when a longer branch had more hits than the note count, unlike the live play.
- With plugout's AUTO SCRATCH, the live note count left out the scratch notes of every branch, for either player, and could reach 0.

The unjudged notes are now those of the branches taken. The summary and the replay results of such a chart carry how many judgments the play had to make in the optional `playedNoteCount`. Other charts keep their results, and a stored result without the field keeps its BP until it is re-judged.
