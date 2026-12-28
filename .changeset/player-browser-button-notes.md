---
'@be-music/player-browser': minor
---

The built-in skins draw 9 KEY in the colours of the nine buttons, instead of the flat white and blue of the keys-and-scratch modes. The notes are round, glossy bars, the lanes and their key beams take the buttons' colours, and the keys under the judgement line are round instead of square. A line across a note's middle marks its judgement position, which the note is centred on; mines, potions and invisible notes are centred too.

A Pixi skin receives the colour as `button` in `renderNote`, `renderLongNote` and `renderMine`, and the stage's `layout` in `renderLanes`.
