---
'@be-music/chart-source': minor
---

Remove `json` from `BeMusicSourceFormat`. A chart written as Be-Music JSON has its events on BMS channels, so its `sourceFormat` is `bms`; as a format of its own it missed every rule that asks for a BMS chart. Replace `createEmptyJSON('json')` with `createEmptyJSON()`.
