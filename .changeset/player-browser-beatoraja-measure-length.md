---
'@be-music/player-browser': patch
---

Place BPM changes, STOPs and notes inside a short or long measure (`#xxx02`) at their real time on beatoraja skins. The note distribution, BPM graph, song length and end-of-notes timer read a position inside any measure as if the measure were 4/4, so at 120 BPM a change in the middle of a half-length measure came at 1000 ms instead of 500 ms.
