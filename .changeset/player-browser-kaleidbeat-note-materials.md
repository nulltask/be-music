---
'@be-music/player-browser': patch
---

Draw KaleidBeat's skin note images: LR2 skins draw each long note with its CN, HCN or HLN images and the body image for its state, falling back part by part to the LN images, and draw potions with `#SRC_POTION`. beatoraja skins draw potions with the note set's `potion` image. A skin without a potion image draws potions with the mine image in inverted colours instead of the plain mine image.
