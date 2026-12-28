---
'@be-music/player-browser': patch
---

LR2 themes packed in `.dxa` archives load faster and hold far less memory, as an image, font or video is unpacked only when a scene uses it. TGA images decode about five times as fast, and decoded TGA and DDS pixels are uploaded without copies.
