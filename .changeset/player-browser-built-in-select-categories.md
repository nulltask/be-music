---
'@be-music/player-browser': minor
---

The built-in select screen lists the library by category, while the LR2 and beatoraja screens keep their own folders. A collection's `categories` gives what the host knows of it, and `createSelectScene` takes the player's `favorites` and reports changes through `on.favorites`. A position carried from one tree to the other lands on the same chart.

- A library with nothing to play opens on the Registry's offer. A folder read in parts asks the host for its next part through `on.more`.
- The skins draw a loading bar, whose icon spins on Synesthesia (slower with reduced effects, still with effects off), and what a folder says of a chart (an entry's `note`). The Plain skin counts a folder of folders by its folders, and Synesthesia heads such a list as folders and gives the folder of a Registry Artist, Team or Package its own icon.
- The screen remembers the folder, the focused chart and the sort for each key filter across plays, and the last selected entry of closed folders and nested categories across sessions, even when the chart order changes. Folders of the same name keep separate sorts, and lists with a fixed order keep it.
- Library, Level, Added from and Discover keep the selected row and the visible order during catalog updates. Removals and availability changes apply immediately, and the new order shows when the folder reopens.
- The native select screen can filter the open folder by text, source and playability, tells how many charts the playability filter hides while offline, and can launch a separate global text search.
- A changed search text is reported through `on.searched`, so the host can search the Be-Music Registry. The results past the library's are listed under heading bars, which the Plain and Synesthesia skins draw as rules.
- The key filter goes on after 9 keys to 24 and 48 keys, and to the other key counts found in the library: those of bmson charts and the declared `#4K`, `#6K` and `#8K` of BMS charts. LR2 keeps its original cycle.
- F9 toggles a chart or fixed course favorite, and F10 switches between music and courses. In a package, artist or team folder, F10 opens a fixed course containing the selected chart or another visible chart, and F10 again returns with the same folder filter. Gamepad keys 3 and 5 are assigned to favorites and course selection.
- The controller menu switches categories and adjusts the folder filters. `createGamepadMenuInput` is exposed so that dialogs can accept the same controller buttons as the player.
