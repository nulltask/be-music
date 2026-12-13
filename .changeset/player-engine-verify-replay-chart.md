---
'@be-music/player-engine': minor
---

`@be-music/player-engine/replay` exports `verifyReplayChart`, which compares a replay's `chart` section with a play fingerprint document: the lane mode, each note's time rebuilt from the document's positions, measure lengths, BPM changes and stops, long notes, mines, the judge rank and TOTAL. It reports `verified`, a `mismatch` with its reason, or `unchecked` for plays it cannot compare (an assist, a NONSTOP run, a chart's own NOTES option, a negative BPM or STOP), so a server can tell an edited replay from the chart it claims to have played.
