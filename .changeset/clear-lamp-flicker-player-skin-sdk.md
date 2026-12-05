---
'@be-music/player-skin-sdk': minor
---

`resolveClearLampLight` flickers every lit clear lamp at full brightness, flashing towards white every `CLEAR_LAMP_FLICKER_MS` (100 ms), instead of dimming a FAILED lamp every 500 ms. The near-white HARD and MAX lamps take a deeper tint between flashes (ice blue, and more saturated hues) so their flicker shows too. The light also reports `flash`, so a skin can swell its glow on each flash. `CLEAR_LAMP_FLICKER_MS` replaces `FAILED_LAMP_BLINK_MS`.
