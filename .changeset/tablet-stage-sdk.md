---
'@be-music/player-skin-sdk': minor
---

Add `BeMusicSkin.narrowStage`, a gameplay canvas for landscape screens nearer 4:3 than 16:9 such as a tablet's, and the built-in `narrowCabinetStage`: the cabinet's lanes, HUD and 480 px height on a fluid stage 640 to 854 px wide. `resolveBeMusicStage` picks it in the standard layout below `NARROW_STAGE_MAX_ASPECT` (1.6) for charts that fit it (`supportsNarrowLayout`: every play mode but 24 / 48 KEY).

`resolveCabinetLayout` and `resolveCabinetBGARect` follow the stage's width, dropping the score graph when the right-hand column gets too narrow. A stage's `doublePlaySideInset` puts double play's banks at its edges, as `twoPlayerSideInset` does for two players; on the narrow stage both are split, with the chart, the BGA and the judgement panel in the column between the banks. `isSplitPlayfield` tells a skin to draw such banks one by one.
