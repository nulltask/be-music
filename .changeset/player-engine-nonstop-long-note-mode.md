---
'@be-music/player-engine': patch
---

Apply LN MODE to a NONSTOP course stage by stage. The stitched chart now says which long notes have a mode of their chart or of the course's `ln` / `cn` / `hcn` constraint, and `applyUndefinedLongNoteMode` changes only the others. Until now a course stitched as BMS had its named LNs turned into CNs or HCNs, and one stitched as bmson kept as LNs the notes its stages left open.

`verifyReplayChart` holds the long-note modes of a NONSTOP play to the stitched chart: a named mode is the only one, and the notes no stage names a mode for are all played in one. It does so for a course with a negative BPM or STOP too, whose notes it did not check at all.

`verifyReplayChart` no longer calls two plays a mismatch: a NONSTOP play with a mine right behind the end of a long note of the stage before, which the rounded positions of the document put under the note, and a play of a chart without a single object.
