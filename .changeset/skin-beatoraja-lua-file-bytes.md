---
'@be-music/skin-beatoraja': patch
---

A beatoraja Lua skin reads back exactly the bytes it wrote with `io` and `main_state.file_*`. Text cut inside a character, as ModernChic cuts the title of the last chart to 32 bytes, came back changed, so a skin that compares it took a retry of a chart with a long Japanese title for another chart. `seek` and `read(n)` count bytes, as Lua does.
