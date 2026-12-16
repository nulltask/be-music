---
'@be-music/app-registry': minor
---

Accept KaleidBeat's `.bmc` and `.bmd` charts. A `.bmd` is read with its object IDs in base 62, as the player reads it; its synthesizer sounds need no file, and the SoundFont its `#SOUNDFONT` names is delivered with the chart, with a warning when the upload lacks it. With the derivatives right, the video Container compresses that SoundFont the way the default font is built, into an SFe bank of Ogg Vorbis samples at quality 5, keeping only the instruments, notes and velocities the charts that name it play (`soundfont-sfe-vorbis-2`), and the browser profile delivers it under the path the chart names; the download profile keeps the upload. Bemuse exports leave these charts out.
