---
'@be-music/chart-model': minor
---

Add `resolveChartMIDIFile`, which gives the MIDI file a chart names with `#MIDIFILE` and the `#SOUNDFONT` it asks for, and `createMIDIFileEvent` and `midiFileSampleKey`, the background object and the sample key an audio backend plays the rendered file with. No chart holds that object, so notes, replays and fingerprints stay as they were.
