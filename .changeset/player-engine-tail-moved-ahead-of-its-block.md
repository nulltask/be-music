---
'@be-music/player-engine': patch
---

End a long note held into a `#CONDITIONAL` block at the block when the branch taken has its end before the block. The play judged it there, but the replay recorded the earlier end, so re-judging judged the note too soon and could reach another max combo or gauge. Older replays are re-judged as before.
