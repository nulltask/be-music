---
'@be-music/player-scene-model': patch
---

A search of several words that no chart holds as typed now finds the charts that hold every word, in any order and in different fields: `roop colorbar` finds the title `colorbar` by the artist `roop`. The whole text used to have to be in one field.

The search also reads a chart's sub-artist: `#SUBARTIST`, else `#MAKER`, or a bmson chart's `subartists`.
