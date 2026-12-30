---
'@be-music/skin-beatoraja': minor
---

Know bmz-player's session mode (1970) and difficulty table ids (texts 20400-20410 and op 20411), by number and by name, so a skin written for it shows how the play was started and the chart's levels in the tables. `BMZ_NUM`, `BMZ_TEXT` and `BMZ_OP` name them, `BMZFacts` takes `sessionMode` and `tableLevels`, and `/scene` exports `planBMZSessionMode`, which tells the mode from the way a play starts.
