---
'@be-music/player-ui-vue': patch
---

Leave an element its defaults where a prop is not set. Vue wrote 0 or an empty string instead, so `BeMusicPreviewHUD` started at volume 0 without `volume`, `BeMusicPreviewStart` had no mode, and `BeMusicChartScore` had no column length or beat height. A prop set back to `undefined` returns to the default too.
