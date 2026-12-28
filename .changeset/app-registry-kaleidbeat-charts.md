---
'@be-music/app-registry': minor
---

Accept KaleidBeat's `.bmc` and `.bmd` charts. A `.bmd` is read with its object IDs in base 62, as the player reads it, and its synthesizer sounds need no file. A chart's note count, length, BPM range, mode and `long-notes` feature count the `#DEFAULT` branches of its `#CONDITIONAL` blocks. Bemuse exports leave these charts out.

The SoundFont a chart's `#SOUNDFONT` names is delivered with the chart, with a warning when the upload lacks it. With the derivatives right, the video Container compresses it the way the default font is built, into an SFe bank of Ogg Vorbis samples at quality 5, keeping only the instruments, notes and velocities the charts that name it play (`soundfont-sfe-vorbis-2`), and the browser profile delivers it under the path the chart names; the download profile keeps the upload.

The MIDI file a chart names with `#MIDIFILE` is delivered too, with the chart's `#SOUNDFONT` kept whole for it and a warning when the draft lacks the file. The previews the Registry generates leave the MIDI file out.
