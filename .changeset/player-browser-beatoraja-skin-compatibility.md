---
'@be-music/player-browser': minor
---

Draw beatoraja skins closer to beatoraja, checked against its source and the skins people use:

- Place texts by the top of their capitals, as libGDX does. They sat too low, by up to half a line in skins with `.fnt` fonts. TTF texts now have their shadow, and a text whose destination has no width is no longer hidden.
- Draw every `bga` destination a skin has, each in its own place in the order, and follow each destination's `stretch`, cropped where beatoraja crops.
- Draw the judge words and combo digits at the place and in the order of the skin's `judge` destinations, with their offsets and `shift`.
- Draw notes as tall as `note.size`, stepped by their image's timer and grown by the beat (`note.expansionrate`), let missed notes fall where the skin has `note.dst2`, and show the four bodies of hell charge notes.
- Apply the offsets a player sets, "All offset(%)" for the whole skin included.
- Blend with beatoraja's factors (add, multiply, inverted), and tint with the destination's colour.
- Draw the hit error meter, the timing distribution, the gauge, judge and score graphs and the BPM graph from the play's own judgments, the ones with a negative width or height from the other side.
- Draw the song list as beatoraja does: each bar's own image, title, level, lamp, trophy and labels, and a folder's lamp and graph.
- Show the elements a skin draws under the pointer alone (`mouseRect`) only there.
- Play the movies a skin uses as images, looped from the start of each screen.
- Show a destination only while both its `draw` and its `op` hold, and return to the first keyframe when `loop` is past the last one.
- Step a setting back on Shift or on the side of a button its `click` names, and run a button's Lua function.
- Hide an `imageset` whose value picks no image instead of showing another one, and use an image's whole texture for a size of -1.
- Give a result skin that reads the play while it loads the play it is about to show (`createBeatorajaResultLoadState`).
