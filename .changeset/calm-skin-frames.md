---
'@be-music/player-browser': patch
---

beatoraja skins draw their images, numbers, bar lists and judge graphs without making new objects for each of them every frame, so the browser stops for garbage collection far less often on heavy skins. What they draw is unchanged.
