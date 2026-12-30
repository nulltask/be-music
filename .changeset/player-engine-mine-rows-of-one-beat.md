---
'@be-music/player-engine': patch
---

Open a replay played with the scroll modifier REMOVE, an ADD mine modifier and EXTRA NOTE on a chart with a very fast tempo. Playback refused it with "no recorded normal note at …": REMOVE takes the beats from the times, so the rows of one microsecond were next to nothing apart in beats too, and the replay did not tell which row each mine was on. Replays recorded before are still refused.
