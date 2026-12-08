---
'@be-music/player-browser': patch
---

Ogg Vorbis keysounds no longer lose their attack in Safari. Safari's `decodeAudioData` drops the first 128 frames of nearly every Ogg Vorbis file, and up to 44 ms of a short keysound. The player now decodes a 40 ms probe before the first Ogg Vorbis sound, and where the start is cut it decodes Ogg Vorbis with libvorbis (`@wasm-audio-decoders/ogg-vorbis`, loaded on demand, on the compute workers). Chrome and Firefox decode natively as before.
