---
'@be-music/player-browser': patch
---

Shorten the pauses around the start of a song with an LR2 or beatoraja skin, and leave the browser less to collect while it plays. The images of the screens before stayed in memory until the browser collected them, over a gigabyte with an HD skin, which could hold up the decide screen for some 20 ms. An image is now freed with its texture. The characters of a skin's `#LR2FONT` and `.fnt` fonts are read once instead of at every song, an LR2 screen loads only the fonts it draws with, and the sheets of a font are unpacked and colour-keyed without holding up the decide screen. The judge graphs of a beatoraja skin no longer build a key to compare on every frame.
