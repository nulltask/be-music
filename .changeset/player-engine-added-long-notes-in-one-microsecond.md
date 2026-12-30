---
'@be-music/player-engine': patch
---

Number the notes that share a lane and a time in a replay (`alternate`) also when an option made only some of them long notes, and make the same ones long on playback. A very fast tempo puts several notes of a lane in one microsecond, and the replay did not tell which of them the option had chosen. The chart verification goes by the numbers too: it could take such a play for one of another chart once a lane option had parted the notes.
