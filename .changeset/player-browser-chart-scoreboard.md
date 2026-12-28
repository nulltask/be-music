---
'@be-music/player-browser': minor
---

The built-in select screens show what the Be-Music Scoreboard knows of a chart: the opponent's clear lamp beside the player's on each row, and on the card the opponent's score and the difference, the player's place and the clear rate. The host answers it through `records.scoreboard`, and the new `on.around` event reports the charts around the cursor for it to ask about. The space is kept while nothing is known, so a late answer moves nothing.

The built-in select screen can also offer sorts by the Scoreboard's records: pass `scoreboardSorts` to `createSelectScene`, and give the order of the folder it asks for with `SelectScene.setFolderOrder`. `SelectScene.sortChoices` tells the sorts on offer, and Synesthesia names the sort in force beside the number of charts.
