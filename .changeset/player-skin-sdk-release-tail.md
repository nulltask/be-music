---
'@be-music/player-skin-sdk': minor
---

Tell a skin how a long note's tail is taken: `BeMusicLongNote.releaseTail` is set on a charge note whose tail is judged on the release, and `judgedTail` is `false` where nothing is judged at the tail, as on an HLN, which reads `'hcn'`. `resolveLongNoteMarks` reports the first as `release`.

`releaseTriangle` gives the solid triangle the built-in skins point down at a tail to let go of, at one size on every lane when it is given the white lane's width. `backSpinChevron` points down at the tail too, instead of up the lane. The built-in skins draw both in lime (`TAIL_MARK_COLOR`) inside a dark rim (`TAIL_MARK_RIM`), so they stand out from the white notes beside them and from a lit key beam, and `fillTailMark` draws one on a Canvas 2D context.
