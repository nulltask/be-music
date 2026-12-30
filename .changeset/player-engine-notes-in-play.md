---
'@be-music/player-engine': minor
---

Give a host only the notes in play of a chart with `#CONDITIONAL` blocks. The `notes`, `landmineNotes` and `invisibleNotes` of a UI frame held those of every branch, and each reader had to leave out the ones marked `conditionalHidden`; now they hold those of the branches in play, and are other arrays once a block picks or a seek changes what is in play. `PlayerUIFrameNote` has no `conditionalHidden` any more.

Add `listNotesInPlay`, `isNoteInPlay` and the types `NoteInPlay`, `MineInPlay` and `NotesInPlay` to `@be-music/player-engine/display`, for a host that reads `PreparedPlaybackChartData` itself. A prepared chart marks the notes of the branches a play does not start on from the start, not only once the play runs.
