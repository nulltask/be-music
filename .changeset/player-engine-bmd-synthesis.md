---
'@be-music/player-engine': minor
---

Play KaleidBeat `.bmd` charts:

- `PlayerOptions.soundFontPath` names the SoundFont an audio session synthesizes the chart with when the chart names none.
- A `.bmd` chart's mines deal the damage read in base 62, in play and in the replay.
- A replay marks such a chart with `chart.bmd: true`, so that a display can tell its scores apart. The replay of a BMD stage cut out of a NONSTOP play has the mark too.
