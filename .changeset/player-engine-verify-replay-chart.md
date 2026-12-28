---
'@be-music/player-engine': minor
---

`@be-music/player-engine/replay` exports `verifyReplayChart`, which compares a replay's `chart` section with a play fingerprint document, so a server can tell an edited replay from the chart it claims to have played. It checks the lane mode, each note's time rebuilt from the document's positions, measure lengths, BPM changes and stops, long notes, mines, the judge rank and TOTAL (absolute for a v0.21 bmson chart), and the judged FREE ZONEs with their lane, start, end and inner notes. A long-note or mine modifier may change only what it is defined to, and the count the replay reports for it must be the number of changes found.

It reports one of three results:

- `verified`.
- `mismatch` with its reason.
- `unchecked` for a play it cannot compare: an option that builds another chart such as EXTRA NOTE or BATTLE, a NONSTOP run, a chart's own NOTES option, a negative BPM or STOP, or a `#CONDITIONAL` block in which either player took a branch other than `#DEFAULT`.

It accepts the mines on a note or inside a long note that an older replay holds: a play leaves such mines out now, but the replay plays back and re-judges with them.
