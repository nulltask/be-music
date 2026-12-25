---
'@be-music/player-browser': minor
---

The play scene plays KaleidBeat `#CONDITIONAL` branches: it draws the notes of the branches in play only, takes `LAMP` from the new `conditionalLamp` option, and a replay plays back the branches and `LAMP` it recorded. A replay's ghost shows the branches that replay took, with each long note ending where those branches put it.

Preload conditional BGA assets and refresh the beat, scroll, speed and BGA timelines on branch changes and seeks.

Keep notes, bar lines and BPM and STOP guides in sync when a branch changes the tempo or scroll rate on a beatoraja skin.

Move the bar lines when a branch changes the length of a measure, on every skin; they stayed where the default path put them. A beatoraja skin's BPM change warning follows the branch too.

Keep conditional choices available when the decide scene prepares the chart itself, so AUTO plays and records the selected sounds.
