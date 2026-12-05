---
'@be-music/player-browser': minor
---

A play can render through a smaller audio buffer for less output latency. `PlaySessionOptions.audioOutputBuffer: 'small'` opens the play's own AudioContext with `latencyHint: 0` instead of `'interactive'` (the default, `'standard'`); in Chromium on macOS that halves the buffer to 128 frames and cuts the output latency by 5–7 ms, with less headroom against drop-outs. The audio service's system context keeps the standard buffer. `AudioService.openPlayGraph` takes the choice as `outputBuffer`, and the `AudioOutputBuffer` and `PlayAudioGraphOptions` types are exported from `@be-music/player-browser/audio`.
