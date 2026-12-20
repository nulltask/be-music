---
'@be-music/player-browser': minor
---

The built-in select screen lists the library by category, while the LR2 and beatoraja screens keep their own folders: a select policy's `layout` picks the tree, a collection's `categories` gives what the host knows of it, and `createSelectScene` takes the player's `favorites` and reports changes through `on.favorites`. A position carried from one tree to the other lands on the same chart. The built-in screen opens a library with nothing to play on the Registry's offer, asks the host for the next part of a folder read in parts through `on.more`, and its skins draw the loading bar and what a folder says of a chart (an entry's `note`).
