---
'@be-music/skin-beatoraja': patch
---

beatoraja skins load faster. A Lua file of a skin is compiled once and run again from that, instead of being compiled for each screen of each song; the files of the skins used last stay compiled, up to a megabyte of source. Copying the header of a JSON skin, picking the default files of a skin and placing its judge words and combo numbers take less time. The destinations of a skin share one object shape, which the renderer reads faster each frame.
