---
'@be-music/chart-parser': patch
---

A header with another character than a space after its name was dropped, such as `#BMP01:movie.wmv`, `#SUBTITLE<SP ANOTHER>` or `#PLAYLEVEL:5`, and an `#ENDIF;` left its block open. They are read where LR2 and beatoraja read them.

Damaged object data keeps its other objects in place: every two characters are a slot, and an unusable character, a space included, reads as `0`, as in LR2. Unusable characters took no slot before, and the data ended at the first space.

Read `#GENLE`, a misspelling, as `#GENRE`, as uBMplay does.
