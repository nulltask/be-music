---
'@be-music/player-browser': minor
---

Draw LR2 skins closer to LR2 and OpenLR2, checked against the skins people use:

- Read each skin again as its scene starts, so its `#IF` rows see the options, the chart, the course and the result of that moment.
- Draw every element in the order the skin declares it, with DxLib's blend modes (opaque, add, subtract, multiply, inverted), rectangles for the black and white special graphics, and `#TRANSCOLOR` for pictures without an alpha channel.
- Fill in the values that read 0 or blank on the decide, play and result screens: the best record, the folder's other charts, the target, the options, the course and the player's name.
- Follow the skin's own timing on the result screen (`#STARTINPUT`, the graph's draw time, the record update, `#FLIPRESULT`), and stamp the skin's cells along its gauge and score graphs.
- Draw the measure lines opaque and the `#SRC_AUTO_*` notes on the lanes an auto scratch plays, whatever the skin's options.
- Run the full gauge's timers from the start of a play whose gauge starts full, and on a course stage entered below 100 % on HARD, DEATH, P-ATTACK or G-ATTACK until its first judgment, and the full combo's after an empty POOR too.
- Run a timer on after its animation has played, keep the key-off animations, and draw a long note that is not held at half opacity.
- Draw CSV skins written for beatoraja with beatoraja's ids, gauges, judgments, buttons and digits, and with its graphs of the notes, the BPM and the timings on the select, play and result screens.
- Load `.cim` images, and free the stage files, back images and banners the select screen no longer draws.
- Move the volumes and the song list by dragging a skin's sliders, and set the lane keys, the skin's options and the replay save rule from its buttons.
- Show the internet ranking and the rival on the select and result screens, and pace a play against the course of the best score when the host has its replay.
- Show the filter column, the help texts (`#HELPFILE`), the titles for new charts and a rival's lamps on the select screen.
- Draw the lane covers, LIFT, image sets, missed and growing notes, PMS characters and bar parts of a CSV skin written for beatoraja.
- Keep the search box on the place the skin gives it on every canvas size, those of an LR2 patched to HD (1280×720) or FHD (1920×1080) included, and swipe the song list by the skin's own row height.
- Close a scene while one of its videos still loads without an error.

The decide, play and result scenes take `chartFacts` (from the new `resolveSceneChartFacts`) and `playerName`, the select scene takes `playerName`, and the decide scene takes `replay`. Every scene takes `volumes` (`SceneVolumeSettings`). The select, decide and play scenes take `savesScore`, the select scene `replayAutoSave` (`ReplayAutoSaveSettings`) and `on.keyConfig`, the play scene `bestScoreReplay`, and the result scene `ranking`. `SelectRecords.hostFacts` gives a select skin what the host keeps of a chart and of the player, and `on.around` now reports the charts around the cursor on every family's select screen.
