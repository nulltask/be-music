---
'@be-music/player-browser': minor
---

Keysounds and BGM reached the speakers 12 ms late through the default split compressor, because each browser `DynamicsCompressorNode` delays its output by a fixed 6 ms look-ahead. The compressors now run by default in an audio worklet with no look-ahead (`CompressorEngine` `'low-latency'`), which takes the same parameters and soft-clips the last stage under full scale. `PlaySessionOptions.audioCompressorEngine`, `PlaySession.setAudioCompressorEngine` and `AudioBusHandle.setEngine` choose between it and the native compressors (`'native'`), `parseCompressorEngine` parses a stored value, and `AudioBusHandle.ready` settles once the chosen engine is in place. A browser without audio worklets keeps the native compressors.
