---
'@be-music/chart-parser': patch
---

Read KaleidBeat's bmson fields for its BMS headers: `ln_type` and a note's `t` of `4` make an HLN, and `info.difficulty`, `comment`, `midi_file`, `chara_file`, the loading images, the system sounds, `song_sound_mode`, `options` (with `enable_constant`, `enable_forecast` and `display_invisible`), `target_hash` and `bga.poor_mode` fill what `#DIFFICULTY`, `#COMMENT`, `#MIDIFILE`, `#CHARFILE`, `#LOADINGFILE` … `#TARGETHASH` and `#POORBGA` fill. The fields stay in the document, so a bmson chart is written back with them.
