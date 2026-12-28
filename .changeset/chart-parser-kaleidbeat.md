---
'@be-music/chart-parser': minor
---

Read KaleidBeat's `.bmc` commands and its `.bmd` dialect (`parseBMS(text, { bmd: true })`, `parseChart(text, 'bmd')`). The headers are kept in fields of `bms`, which `EXTENSION_HEADER_COMMANDS` and `END_OBJECT_HEADER_COMMANDS` list. `#CONDITIONAL` blocks are kept in `bms.controlFlow`; without the `conditionalBranches` option their first `#DEFAULT` block is played, with an `unsupported-conditional` diagnostic.

Read KaleidBeat's bmson fields, which stay in the document, so a bmson chart is written back with them:

- `ln_type` and a note's `t` of `4` make an HLN. `info.difficulty`, `comment`, `midi_file`, `chara_file`, the loading images, the system sounds, `song_sound_mode`, `options` (with `enable_constant`, `enable_forecast` and `display_invisible`), `target_hash` and `bga.poor_mode` fill what `#DIFFICULTY`, `#COMMENT`, `#MIDIFILE`, `#CHARFILE`, `#LOADINGFILE` … `#TARGETHASH` and `#POORBGA` fill.
- `text_events`, `judge_rank_events` and `speed_events` become `#TEXTxx`, `#EXRANKxx` and `#SPEEDxx` objects.
- `potion_notes`, `dummy_notes`, `dummy_mine_notes` and `dummy_potion_notes` become potion and dummy objects on the lanes their `x` names, a potion keeping its exact `recovery` on `event.bmson.recovery`.
- A zone of `free_zone_channels` on the scratch lane (`x` 8, or 16 for the 2P side) becomes `SG` / `SI` FREE ZONE objects from `y` to `y + l` (one beat without `l`). Zones that overlap or touch on one side are merged, and the entry's `name` sound plays as a BGM object at each zone's start.

Read `#DISPLAYBPM` and numeric bmson `info.display_bpm` as selection metadata.
