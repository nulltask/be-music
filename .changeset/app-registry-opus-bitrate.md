---
'@be-music/app-registry': minor
---

The browser profile's keysounds are smaller: recipe `web-opus-2` encodes a stereo sound at 96 kbit/s and a mono sound at 48 kbit/s, by the channels in its WAV or FLAC header, where `web-opus-1` gave every sound 128 kbit/s. 96 kbit/s is the lower end of Xiph's recommendation for stored music, and Opus scored best at that rate in the 2014 public multiformat listening test. Releases prepared before keep their files; a new preparation converts the sounds again.
