---
'@be-music/skin-beatoraja': patch
---

An element whose `timer` is negative runs on the scene's own clock, as in beatoraja, instead of never being drawn. A skin that picks a timer with an expression such as `-1 + 144 * started` lost its score graph on the play screen.
