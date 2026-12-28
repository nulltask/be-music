---
'@be-music/player-scene-model': patch
---

Fix `restoreBrowse` when several folders share a name: it opened the first of them. It restores the selected chart or course in the folder that lists it, and keeps the parent cursor on that folder.
