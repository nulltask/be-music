---
'@be-music/player-browser': minor
---

The play scene plays KaleidBeat `#CONDITIONAL` branches: it draws the notes of the branches in play only, takes `LAMP` from the new `conditionalLamp` option, and a replay plays back the branches and `LAMP` it recorded. A replay's ghost shows the branches that replay took, with each long note ending where those branches put it, on the second playfield too.

Preload conditional BGA assets, the key-bound images (`#SWBGA`) of every branch included, and refresh the beat, scroll, speed and BGA timelines on branch changes and seeks.

Keep notes, bar lines and BPM and STOP guides in sync when a branch changes the tempo or scroll rate on a beatoraja skin.

Move the bar lines when a branch changes the length of a measure, on every skin; they stayed where the default path put them. A beatoraja skin's BPM change warning, its current BPM, its white and green numbers and its end-of-notes timer follow the branch too.

Keep conditional choices available when the decide scene prepares the chart itself, so AUTO plays and records the selected sounds.

Measure the play's length, its audio tail and the wait before the result by the branches in play, so a play does not run on for the notes and sounds of a branch it did not take.

Play back and retry a replay whose branches moved its notes, and keep drawing a long note that a branch lengthened on a chart with `#SCROLL` or `#SPEED`.

Keep the BGA area when only a branch brings a BGA or a key-bound one, leave out the invisible notes of a branch not in play, and place the ghost beside the playfield by the notes in play.
