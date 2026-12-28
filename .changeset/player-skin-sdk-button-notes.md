---
'@be-music/player-skin-sdk': minor
---

Tell a skin the colour of the 9 KEY button a note and a lane belong to: `button` on `BeMusicNote`, `BeMusicLongNote`, `BeMusicMine`, `BeMusicInvisibleNote`, `BeMusicLayoutLane` and `BeMusicLaneFrame`, from `resolveButtonColor`.

The built-in skins draw 9 KEY in those colours (`BUTTON_NOTE_LOOKS`), and export what they draw with:

- `resolveButtonNoteHeight` and `buttonNoteBars` give a round, glossy note, centred on the judgement position, and `buttonNoteBody` a long note's body between two of them. `fillButtonNote` and `fillRoundBar` draw them on a Canvas 2D context.
- `buttonLaneColor` tints a skin's own lane colour with the button's, and `buttonKeyCircle` places the round key under the lane.

`resolveCabinetLayout` starts the 9 KEY keys lower, clear of the notes on the judgement line.
