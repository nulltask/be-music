---
'@be-music/player-ui': patch
---

The DOM playfield dropped frames on dense charts because every part canvas cleared and repainted each frame. A part now repaints only when its data changed (a still BGA image counts as unchanged; a video or keyed layer still repaints), hides its canvas while it has nothing to draw so the browser does not composite an empty layer, and the judgment display sets the canvas font only when it changes.
