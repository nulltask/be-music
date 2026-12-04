---
'@be-music/player-browser': patch
---

The gamepad poll, which runs every few milliseconds, no longer builds the arcade controller's button table and lists its entries on every pass; both layouts' button entries are read once.
