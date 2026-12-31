---
'@be-music/player-browser': patch
---

A play goes on after a phone call, Siri, another app or a changed output device has stopped its audio. The play follows its AudioContext's clock and nothing resumed a context the browser had stopped, so the play stood still until it was paused and resumed. The context is now resumed at once, or else when the page is in front again or at the player's next key, touch or click. A paused play stays paused.
