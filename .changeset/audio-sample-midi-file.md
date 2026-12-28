---
'@be-music/audio-sample': minor
---

Add `renderChartMIDIFile`, which renders the MIDI file a chart names with `#MIDIFILE`, with the chart's `#SOUNDFONT`, a given font or the default one. When the file or a font cannot be loaded, it reports a warning and gives no sound.
