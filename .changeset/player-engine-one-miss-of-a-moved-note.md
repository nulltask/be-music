---
'@be-music/player-engine': patch
---

Give a 9 KEY note one miss when a `#CONDITIONAL` block moves it after the miss, as the play did. Under beatoraja, re-judging took the note at its new place for another one and charged it a second miss. A replay now records where such a note stood before the block moved it (`movedFrom`). Older replays are re-judged as before.
