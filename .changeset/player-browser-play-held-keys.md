---
'@be-music/player-browser': patch
---

Fixes to the keys held during a play:

- A lane key held as the window loses focus no longer stays down for the rest of the play. The page gets no key-up event for it, so the player now lets every held key go when the focus leaves.
- Turning a gamepad's turntable back presses the new direction before it lets the old one go, so the scratch lane stays down through the turn and a long note held on it goes on.
