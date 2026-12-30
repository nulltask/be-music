---
'@be-music/player-engine': patch
---

Take the background sounds of a play from `listAutoPlaySounds`, the list previews and offline renders use, and decide in one place whether a negative-BPM reversal or a `#CONDITIONAL` branch leaves a sound out, for playback, seeks and volume changes alike. Plays sound as before.

Remove `emptyPoorCountsInPoorDisplay` from the ruleset tables. Nothing read it; `poorCountsEmptyPoors` tells whether a ruleset's POOR counts its empty POORs.
