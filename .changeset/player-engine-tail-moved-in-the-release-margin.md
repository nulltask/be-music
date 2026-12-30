---
'@be-music/player-engine': patch
---

Re-judging a 9 KEY BMD play under beatoraja could count a `GOOD` for a long-note release that the play counted as a `POOR`, when a `#CONDITIONAL` block moved the end of the note shortly after the release. The release waited out beatoraja's margin, and the replay recorded only the moved end. The note now keeps the end it was let go before, as it already did for a release that waits for the end.
