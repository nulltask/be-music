---
'@be-music/player-skin-sdk': minor
---

Add the 2P play side for single play: `resolveGameplayLaneGeometry` and `resolveGameplayLayout` take a `playSide`, and on `'2P'` put a 5 / 7 KEY chart's lanes at the stage's right edge with the scratch on their right and set `BeMusicGameplayLayout.playSide`. `resolveCabinetLayout` reflects every panel for such a layout. New helpers: `supportsPlaySide`, `mirrorRect`, `placeLanesOn2PSide` and `resolvePlaySideBGARect`.
