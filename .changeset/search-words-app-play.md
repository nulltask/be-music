---
'@be-music/app-play': patch
---

Searching charts for several words that none holds as typed now finds the ones that hold every word, in any order and in different fields: `roop colorbar` finds the title `colorbar` by the artist `roop`. Help lists an example.

The search also reads the sub-artist (`#SUBARTIST` or `#MAKER`, or bmson's `subartists`), so a chart can be found by who made it.
