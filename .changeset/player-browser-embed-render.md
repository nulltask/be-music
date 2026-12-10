---
'@be-music/player-browser': patch
---

The embed preview player dropped frames because the Pixi host kept rendering its stage every frame while a DOM-drawn scene had taken the canvas out of the page, and because each frame analysed the audio spectrum even when the skin never reads it. The host now stops rendering while its canvas is out of the page, and the audio spectrum is analysed only when a skin reads it, at most once per frame.
