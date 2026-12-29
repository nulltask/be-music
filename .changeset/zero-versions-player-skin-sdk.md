---
'@be-music/player-skin-sdk': minor
---

`defineSkin` accepts only API version `0` (`BE_MUSIC_SKIN_API_VERSION`). A skin that declares `1`, which earlier SDKs also accepted, is refused: build it against this SDK. The first stable API version will be `2`.
