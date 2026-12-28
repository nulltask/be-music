---
'@be-music/skin-beatoraja': patch
---

A Lua skin's `io.open` and `io.lines` read the files the theme ships, not only the ones the skin wrote. A skin that lists its parts in a text file, such as m_select's select screen, failed to load.
