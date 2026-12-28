---
'@be-music/player-browser': minor
---

Play the MIDI file a chart names with `#MIDIFILE` as background music. It is synthesized in a worker before the play, with the chart's `#SOUNDFONT` or the default font, and sounds once from the start of the chart, at its own tempo and the BGM volume. It follows pauses, seeks, restarts, PRACTICE ranges and the Tempo option, and each stage of a NONSTOP course plays its own. The preview of a chart without a preview file includes it. Without the file or a font the chart plays on after a warning.
