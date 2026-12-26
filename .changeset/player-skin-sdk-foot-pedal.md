---
'@be-music/player-skin-sdk': minor
---

Give the foot pedal of a nanasi pedal chart a lane of its own: `resolveGameplayLayout`, `resolveGameplayLaneGeometry` and the other lane layouts take a `footPedalChannel` and lay the chart out as a 7 KEY side with the pedal across the keys from the scratch. The lane has the new `BeMusicLaneKind` `'pedal'`, so a skin that picks colours by lane kind needs one for it. Add `resolveLanePlayVariant`, `resolveLaneSide` and `FOOT_PEDAL_LANE_WIDTH`.
