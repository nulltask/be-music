---
'@be-music/app-play': patch
---

Fix the Options dialog showing, and saving, other options than the plays use. "Reuse previous arrangement", FLOATING HI-SPEED turning HS-FIX off, and FLOATING HI-SPEED switched during a play did not reach the dialog, so the old values were back after a reload. Every change of a play option now reaches the dialog from one place.
