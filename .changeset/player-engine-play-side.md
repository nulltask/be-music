---
'@be-music/player-engine': minor
---

Add `LaneModeOptions.playSide`: on `'2P'`, `createLaneBindings` binds a 5 / 7 KEY chart's lanes to the 2P side's keys (`B H N J M K ,` and Right Shift by default, or the player's own 2P `laneKeys`), the scratch's second key on Right Ctrl. The lanes keep their channels. `preparePlaybackChart` passes it through.
