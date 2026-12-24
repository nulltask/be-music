---
'@be-music/player-browser': minor
---

The built-in select screen lists the library by category, while the LR2 and beatoraja screens keep their own folders: a select policy's `layout` picks the tree, a collection's `categories` gives what the host knows of it, and `createSelectScene` takes the player's `favorites` and reports changes through `on.favorites`. A position carried from one tree to the other lands on the same chart. The built-in screen opens a library with nothing to play on the Registry's offer, asks the host for the next part of a folder read in parts through `on.more`, and its skins draw the loading bar and what a folder says of a chart (an entry's `note`).

The built-in screen remembers the folder, focused chart and sort for each key filter across plays.

Press F9 to toggle a chart or fixed course favorite and F10 to switch between music and courses on the built-in screen.

Expose `createGamepadMenuInput` so dialogs can accept the same controller buttons as the player. The built-in screen assigns gamepad keys 3 and 5 to favorites and course selection.

Keep the current Discover chart order while browsing, apply removals and availability changes immediately, and use the published order on re-entry.

Keep the selected row and visible order during catalog updates in Library, Level, Added from and Discover. Apply removals immediately and show the new order when the folder reopens.

The native select screen can filter the open folder by text, source and playability or launch a separate global text search.

Restore the built-in sort when reopening a folder while preserving fixed list orders.

Export `playSampleRemoteBytes` so hosts can estimate known remote sample sizes for a chart without loading audio.

Press F10 in a package, artist or team folder to open a fixed course containing the selected chart or another visible chart. Press F10 again to return with the same folder filter.
