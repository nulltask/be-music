---
'@be-music/player-browser': patch
---

Fixes to held keys:

- A lane key held as the window loses focus no longer stays down for the rest of the play. The page gets no key-up event for it, so the player now lets every held key go when the focus leaves.
- The select, decide and result screens forget the held keys then too. On the select screen LR2's key 6, 4 or F3 stayed held after switching to another application, so the next tap could play the saved replay, open the ranking or edit the level; on the result screen a key left held could start a retry.
- Turning a gamepad's turntable back presses the new direction before it lets the old one go, so the scratch lane stays down through the turn and a long note held on it goes on.
