---
'@be-music/app-registry': patch
---

Split each public page's Play into a direct play link and an "Add to library" button. Play opens the chart on Be-Music Play's select screen (`?release=<ID>&chart=<ID>&from=…`) in the folder of the page it came from, and adds nothing; the play dialog and its `POST /play` are gone. The library button opens Be-Music Play's confirmation and, for a signed-in Account that has the subject already, reads "In your library (Artist “…”)", naming each subscription that brings it there. Each track row in a list gains its own "Add to library" button beside Play. Courses and difficulty tables offer "Add the course" and "Register the table", and the pages no longer speak of following.
