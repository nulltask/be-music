---
'@be-music/player-engine': patch
---

Re-judging an LR2 play could charge an empty POOR that the play did not, or miss one it did, when two `#CONDITIONAL` blocks had moved a note or mine and the place between them was more than a second behind the second block. The replay did not tell when the note left its first place, so a press before the second block still found it there. `movedFrom` now always has the first place of a note that moved more than once.
