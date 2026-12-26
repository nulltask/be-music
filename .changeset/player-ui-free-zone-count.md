---
'@be-music/player-ui': patch
---

Count only the notes the player scores in the chart score's note counts: a FREE ZONE of `17` / `27` is drawn but not counted, and a KaleidBeat `SF`–`SI` zone counts once without the scratch notes inside it. `be-music-notes` and `be-music-playfield` draw `frame.freeZones` as a band under the notes.
