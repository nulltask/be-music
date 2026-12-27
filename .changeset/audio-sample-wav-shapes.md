---
'@be-music/audio-sample': patch
---

Three kinds of WAV file were silent and now play: `WAVE_FORMAT_EXTENSIBLE` files with PCM or float samples, which many DAWs write for 24 bits, files cut short of the size they declare, and streamed files with an unknown size.
