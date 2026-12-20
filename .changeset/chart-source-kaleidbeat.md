---
'@be-music/chart-source': minor
---

Add fields to `bms` in Be-Music JSON for the commands only KaleidBeat defines: `cnObjs`, `hcnObjs`, `hlnObjs`, the chart's own loading images and system sounds, `songSoundMode`, `bgaOverflow`, `targetHash`, `soundFont` and the `.bmd` marker `bmd`.

Allow 8 as a declared BMS keyboard size in `bms.keyMode`.

Keep the selection BPM in `bms.displayBPM`, separate from the playback tempo.

Prepared charts can mark channel 26 as a second scratch with `bms.channel26Role`. Charts without this field retain automatic pedal detection.
