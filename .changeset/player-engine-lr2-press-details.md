---
'@be-music/player-engine': patch
---

Judge a press as LR2 does near mines, long notes and empty POORs, in the play and on re-judging alike. A replay with such presses can get another result than before.

- Mines (`lr2`, `dx`, `plugout`): while a mine is the lane's next object, a press goes to it alone. It judged the note behind the mine as well. A mine behind a note still to be judged waits for that note.
- Empty POORs (`lr2`, `plugout`): only the lane's next unjudged note draws one, under `lr2` less than a second ahead. Notes already judged drew them too, so pressing a lane after its last note cost gauge.
- BADs (`lr2`): the press goes on to the lane's next object in the BAD window even when that is a long note or a mine.
- Keysounds (all rulesets but `plugout`): an empty POOR plays the note it is about, as in LR2 and beatoraja, and any other press the last note the lane has got to. It could play the note before.
