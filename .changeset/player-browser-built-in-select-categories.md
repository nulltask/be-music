---
'@be-music/player-browser': minor
---

The built-in select screen lists the library by category, while the LR2 and beatoraja screens keep their own folders: a select policy's `layout` picks the tree, a collection's `categories` gives what the host knows of it, and `createSelectScene` takes the player's `favorites` and reports changes through `on.favorites`. A position carried from one tree to the other lands on the same chart.
