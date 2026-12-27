---
'@be-music/audio-sample': patch
---

A sound file without a single frame turned into one invalid (NaN) sample when it was resampled, which spread to everything computed from the mix, such as the start of a preview. It now stays empty.
