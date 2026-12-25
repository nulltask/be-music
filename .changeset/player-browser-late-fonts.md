---
'@be-music/player-browser': patch
---

Fix skin text staying in a fallback font, or clipped to its widths, when a web font arrives after the text was drawn: the Pixi kit now measures and draws the affected texts again once the font has loaded. This also covers the Japanese parts of a font, which the browser fetches only when a character first needs them.
