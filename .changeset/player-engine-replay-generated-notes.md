---
'@be-music/player-engine': minor
---

A recorded play can be prepared again whichever of the options that add long notes, mines and notes ran together. LR2's ADD LONGNOTES and ADD MINES beside beatoraja's ADD options, EXTRA NOTE or nanasigroove's ADDMINE, and a scratch that went to the background, failed with "Recorded mine is not on a source timeline" and similar errors. `preparePlaybackChart` and `PlayerOptions` take a new option for it, `recordedObjects`: the recorded play's notes, long notes and mines.

The chart's own mines keep their sound and their `#CONDITIONAL` branch when a replay's mines are placed.

`parseReplay` reads a replay of LN REMOVE or LEGACY NOTE with LR2's ADD LONGNOTES and NOTES DOUBLE, which it refused because the copied long note has `tailRemoved` without `generatedLongNote`. It also reads a generated long note that ends in the microsecond it starts in, which a very fast tempo makes.

A mine and a note less than a microsecond apart now take a press in the same order live as in a re-judged replay, under LR2, DX Mode and plugout rules and with STRICTMINE.

`@be-music/player-engine/lanes` exports `removeSessionMines` and `isDuplicatedBattleMode`.
