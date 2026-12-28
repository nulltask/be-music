---
'@be-music/chart-audio-renderer': minor
---

Render the synthesizer sounds of KaleidBeat `.bmd` charts, and the MIDI file a chart names with `#MIDIFILE`, into the mix. A synthesized sound cuts only an earlier sound of its slot whose gate lasts as long. The MIDI file plays from the start of the chart and at its own tempo.

`--soundfont <path>` (`RenderOptions.soundFontPath`) names the SoundFont for a chart that brings none; without it the default font is downloaded on first use. `RenderOptions.onWarning` reports a MIDI file or a font that could not be loaded.
