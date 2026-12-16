---
'@be-music/chart-audio-renderer': minor
---

Render the synthesizer sounds of KaleidBeat `.bmd` charts. `--soundfont <path>` (`RenderOptions.soundFontPath`) names the SoundFont for a chart that brings none; without it the default font is downloaded on first use. `RenderOptions.onWarning` reports a font that could not be loaded. A synthesized sound cuts only an earlier sound of its slot whose gate lasts as long.
