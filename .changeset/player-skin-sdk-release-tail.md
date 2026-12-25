---
'@be-music/player-skin-sdk': minor
---

Tell a skin how a long note's tail is taken: `BeMusicLongNote.releaseTail` is set on a charge note whose tail is judged on the release, and `judgedTail` is `false` where nothing is judged at the tail, as on an HLN, which reads `'hcn'`. `releaseTriangle` gives the solid triangle the built-in skins stand on a tail to let go of, at one size on every lane when it is given the white lane's width, and `resolveLongNoteMarks` reports it as `release`.
