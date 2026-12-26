---
'@be-music/player-browser': minor
---

Draw LR2 skins closer to LR2 and OpenLR2, checked against the skins people use:

- Read each skin again as its scene starts, so its `#IF` rows see the options, the chart, the course and the result of that moment.
- Draw every element in the order the skin declares it, with DxLib's blend modes (opaque, add, subtract, multiply, inverted), rectangles for the black and white special graphics, and `#TRANSCOLOR` for pictures without an alpha channel.
- Fill in the values that read 0 or blank on the decide, play and result screens: the best record, the folder's other charts, the target, the options, the course and the player's name.
- Follow the skin's own timing on the result screen (`#STARTINPUT`, the graph's draw time, the record update, `#FLIPRESULT`), and stamp the skin's cells along its gauge and score graphs.
- Run a timer on after its animation has played, keep the key-off animations, and draw a long note that is not held at half opacity.
- Draw CSV skins written for beatoraja with beatoraja's ids, gauges, judgments, buttons and digits, and with its graphs of the notes, the BPM and the timings on the select, play and result screens.
- Load `.cim` images.

The decide, play and result scenes take `chartFacts` (from the new `resolveSceneChartFacts`) and `playerName`, the select scene takes `playerName`, and the decide scene takes `replay`.
