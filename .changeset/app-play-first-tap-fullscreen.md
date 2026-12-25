---
'@be-music/app-play': patch
---

Go fullscreen on a phone's first tap on the stage. The request was made as the finger went down, before the browser counts the touch as a user gesture, so on a fresh visit it was refused and never made again. It now follows the tap's click, a refused request leaves the next tap to try again, and lane touches during play no longer ask.
