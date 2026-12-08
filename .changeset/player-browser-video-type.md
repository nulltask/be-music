---
'@be-music/player-browser': patch
---

Tell a BGA video's type from its first bytes rather than from its path: a WebM or MP4 delivered under another extension, such as a Registry release's converted video under the chart's `.mpg` path, now plays in Safari, which showed nothing when the type named the wrong format.
