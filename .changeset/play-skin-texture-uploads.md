---
'@be-music/player-browser': patch
---

Shorten the pauses around the start of a song with an LR2 or beatoraja skin, and the stalls when an image is first used during play:

- The skin, chart and character images of a beatoraja skin and the sheets of an LR2 skin's bitmap fonts are uploaded to the GPU before play starts, batched by texture source.
- An LR2 screen loads only the fonts it draws with, and their sheets are unpacked and colour-keyed without holding up the decide screen. The characters of a skin's `#LR2FONT` and `.fnt` fonts are read once instead of at every song.
- An image is freed with its texture. The images of the screens before stayed in memory until the browser collected them, which could hold up the decide screen and the play.
