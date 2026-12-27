---
'@be-music/chart-writer': patch
---

`stringifyBMS` changed which note is judged when a Be-Music JSON chart, or a BMS chart with notes added in an editor, has several notes at one lane and time: it wrote the one with the highest object id and dropped the sounds of the others. It now writes the note that the player judges and puts the other sounds on the BGM channel, where they play as before. A note on the end of an `#LNOBJ` long note and long notes of Be-Music JSON that run into each other cannot be held by BMS and are reported as `long-note-overlap`.
