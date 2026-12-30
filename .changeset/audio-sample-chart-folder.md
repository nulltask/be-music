---
'@be-music/audio-sample': minor
---

A sound is found as the browser finds it: a missing `kick.wav` is replaced by `kick.opus` before `kick.mp3`, letter case never matters on a case-sensitive file system, and a file that does not decode is passed over for the next one that does. A damaged Ogg or MP3 file, or an `.m4a`, which Node cannot decode, used to count as decoded and play as silence. `createSampleLoader` takes the chart's folder as `chartFolder` in place of `baseDir`, and `renderSingleSample` accepts one so that sounds loaded one by one share it. A `#SOUNDFONT` is also found in the parent of the chart's folder.
