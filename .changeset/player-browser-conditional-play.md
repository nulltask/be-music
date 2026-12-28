---
'@be-music/player-browser': minor
---

Play KaleidBeat `#CONDITIONAL` branches. The play scene draws the notes of the branches in play only and takes `LAMP` from the new `conditionalLamp` option, and a replay plays back the branches and `LAMP` it recorded.

- When a branch changes the tempo, the scroll rate or the length of a measure, the notes, bar lines and BPM and STOP guides follow it. On a beatoraja skin the BPM change warning, the current BPM, the white and green numbers and the end-of-notes timer follow it too.
- A long note that a branch lengthened stays drawn on a chart with `#SCROLL` or `#SPEED`, and the invisible notes of a branch not in play are left out.
- The BGA assets of every branch are preloaded, the key-bound images (`#SWBGA`) included, and the beat, scroll, speed and BGA timelines follow branch changes and seeks. The skin keeps its BGA area when only a branch brings a BGA or a key-bound one.
- The play's length, its audio tail and the wait before the result are measured by the branches in play.
- The skins' full-combo animation follows the engine's verdict, as the result's lamp does. The play's result carries the engine's count of the notes played, `playedNoteCount`, by which the BP of the chart's record and of a course stage is counted.
- A replay whose branches moved its notes can be played back and retried. A two-player replay gives each player the branches they took, and on a beatoraja skin the 2P end-of-notes timer (144) follows the last note of the 2P player's own branches.
- A replay's ghost shows the branches that replay took, with each long note ending where those branches put it, on the second playfield too. A ghost beside the playfield is placed by the notes in play.
- The decide screen keeps every branch in the chart it prepares (`DecideScene.resolved`), so a play made with it (`preResolved`) can take any of them, and AUTO plays and records the selected sounds. LN MODE also decides the undefined long notes of the `#WHEN` / `#ELSEWHEN` branches.
- The select screens count the `#DEFAULT` branches, as the play does, in a chart's note count, length, BPM range, main BPM, densities, graphs, key mode, judge rank, TOTAL and LN mode. The preview of a chart without `#PREVIEW` and the PRACTICE bar auditions sound them too, and random courses filter on the same values. Blocks inside a `#RANDOM` / `#SWITCH` branch stay out.
