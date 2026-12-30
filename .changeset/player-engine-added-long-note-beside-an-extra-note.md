---
'@be-music/player-engine': patch
---

Open a replay of a play with added long notes and EXTRA NOTE where a very fast tempo puts one of the EXTRA NOTE notes in the microsecond of an added long note. Playback refused it with "Recorded long-note addition tail is not the next source timeline", as the number recorded for the long note counted the other note too.
