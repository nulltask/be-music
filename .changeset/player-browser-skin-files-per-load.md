---
'@be-music/player-browser': patch
---

Skins draw the files that they name for the screen being shown:

- A beatoraja result skin that picks its images by the result (CLEAR or FAILED, as ModernChic does) shows the ones for this result, not those of the first result shown.
- A font picked in a beatoraja skin's options is used at once, not only after the theme is loaded again.
- Changing a beatoraja skin's options decodes only the images that the skin had not loaded yet. Each change decoded all of them again and kept the old ones in memory.
