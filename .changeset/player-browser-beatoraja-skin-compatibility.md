---
'@be-music/player-browser': minor
---

Draw beatoraja skins closer to beatoraja, checked against its source and the skins people use:

- Place texts by the top of their capitals, as libGDX does. They sat too low, by up to half a line in skins with `.fnt` fonts. TTF and `.fnt` texts now have their shadow, distance-field fonts their outline, a letter the font lacks comes from its fallback, and a text whose destination has no width is no longer hidden.
- Draw every `bga` destination a skin has, each in its own place in the order, and follow each destination's `stretch`, cropped where beatoraja crops. One without a `stretch` takes the player's BGA size and leaves the rest of its place to the skin, while the transparent parts of the picture itself show black.
- Draw the bar lines and the BGA by their destination's keyframes, timer, conditions, Lua, blend and offsets, as every other element. A line that fades in from nothing never showed. The lines' keyframes run from the start of the play, and under LIFT the lines of every beat in the lane show, whatever their offsets.
- Draw the judge words and combo digits at the place and in the order of the skin's `judge` destinations, with their offsets and `shift`. A skin with one judge plate shows every lane's judgments there in 9 KEY and double play too.
- Draw notes as tall as `note.size`, stepped by their image's timer and grown by the beat (`note.expansionrate`), let missed notes fall where the skin has `note.dst2`, and show the four bodies of hell charge notes. The notes' `offsetcenter` says which point of a note stays in place when an offset changes its size; with it the notes grow around their own middle, and the falling and hidden notes take the offsets too.
- Apply the offsets a player sets on every screen, "All offset(%)" for the whole skin included.
- Blend with beatoraja's factors (add, multiply, inverted), and tint with the destination's colour.
- Draw the hit error meter, the timing distribution, the gauge, judge and score graphs and the BPM graph from the play's own judgments, the ones with a negative width or height from the other side. Missed notes leave the two timing displays, and the average of the hit error meter, as they were.
- Draw the song list as beatoraja does: each bar's own image, title (new charts included), level, lamp, trophy and labels, a rival's lamps, and a folder's lamp and graph. A click opens or starts a bar at once.
- Show the elements a skin draws under the pointer alone (`mouseRect`) only there.
- Play the movies a skin uses as images, looped from the start of each screen.
- Show the first stage's subtitle, genre and artist on the decide screen of a course, below the course's name. They were blank.
- Show an element only while both its `op` codes and its `draw` hold, and return to the first keyframe when `loop` is past the last one. A `draw` replaced the `op` codes, so a skin whose judge words have a `draw` showed every word at once.
- Keep the files a theme's Lua skins write until another theme is loaded (`BeatorajaSceneKitCaches.writtenFiles`), so a setting a skin stores in one, such as ModernChic's open side menu, is there on its next screen.
- Step a setting back on Shift or on the side of a button its `click` names, and run a button's Lua function.
- Move the volumes and the song list by dragging a skin's sliders, and set the lane keys and the replay slots' save rules from its buttons.
- Show the internet ranking and the rival on the select and result screens.
- Cut a destination by its `clip_x` to `clip_h`, and let a skin's Lua read the keyboard and the pointer.
- Run the note and judge graphs over whole seconds to the end of the chart.
- Hide an `imageset` whose value picks no image instead of showing another one, and use an image's whole texture for a size of -1.
- Give a skin the play while its Lua `main()` runs: a decide skin the play about to start (`createBeatorajaDecideLoadState`), a result skin the one it is about to show (`createBeatorajaResultLoadState`). `main_state` read its defaults there, so a decide skin that makes a text of the chart's level as it loads showed level 0.
