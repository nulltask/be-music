---
'@be-music/player-engine': patch
---

Judge the objects around a `#STOP` without a positive length in the order of their times, as LR2 does. Such a STOP takes back 1/192 of a measure, so a note after it can come before one at it. The engine walked the notes in chart order and missed a mine waiting behind the first of them, while the replay judged again set it off.
