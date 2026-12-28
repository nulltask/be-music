---
'@be-music/player-skin-sdk': minor
---

Keep double play's lanes together at the centre of the stage on screens narrower than 16:10. `supportsNarrowLayout` and `resolveBeMusicStage` put a 10 / 14 KEY chart on `narrowStage` only for two players, which a host says with the new `twoPlayer` input, and `narrowCabinetStage` no longer sets `doublePlaySideInset`. A stage of a skin's own may still set it.
