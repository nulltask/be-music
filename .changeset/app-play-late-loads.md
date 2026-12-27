---
'@be-music/app-play': patch
---

Show what the player asked for last, however slowly an earlier choice loads. A chart, a course, a replay or a skin that finished loading late could take the screen from a chart started since, lock the options of a play that never showed, or replace its status line.

Keep the skin family and the skin options picked last. When two were picked in quick succession, the one whose files took longer to load replaced the later pick.

Keep a chart that was just picked when the select screen lists new courses in the background, instead of going back to the select screen.
