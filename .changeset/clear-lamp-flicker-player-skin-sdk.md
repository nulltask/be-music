---
'@be-music/player-skin-sdk': minor
---

`resolveClearLampLight` flickers every lit clear lamp at full brightness, flashing towards white every `CLEAR_LAMP_FLICKER_MS` (100 ms), instead of dimming a FAILED lamp every 500 ms. `CLEAR_LAMP_FLICKER_MS` replaces `FAILED_LAMP_BLINK_MS`.
