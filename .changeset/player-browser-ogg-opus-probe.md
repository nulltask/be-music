---
'@be-music/player-browser': minor
---

Add `canDecodeOggOpus` to the `audio` entry: it decodes a 40 ms Ogg Opus sound with `decodeAudioData` and tells whether the browser can, so a host picks an Opus delivery profile only where the keysounds will decode.
